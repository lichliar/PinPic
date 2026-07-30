import MapLibreGL from "maplibre-gl";
import type Supercluster from "supercluster";
import { db, type Photo } from "@/lib/db";
import {
  formatArea,
  formatLength,
  pathLengthMeters,
  pathMidpoint,
  polygonAreaSquareMeters,
  ringCentroid,
} from "@/lib/geo";
import {
  buildClusterIndex,
  filterHiddenGroups,
  filterVisiblePins,
  groupPhotosByPin,
  newestFirst,
  type ClusterOrPoint,
  type PointProps,
} from "@/lib/clusters";

const dateFmt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" });

export interface ExportRenderResult {
  canvas: HTMLCanvasElement;
  /** 瓦片未在超时内全部加载，底图可能不完整 */
  partial: boolean;
  /** 实际使用的输出倍率（可能因尺寸钳制低于请求值） */
  ratio: number;
  /** 请求倍率被钳制降级 */
  downgraded: boolean;
}

const TILE_TIMEOUT_MS = 15_000;
/** Safari 单 canvas 边长上限约 4096 */
const MAX_CANVAS_EDGE = 4096;
const BITMAP_CONCURRENCY = 8;
/** 与 photo-markers.tsx 的 DOM 样式对应的像素尺寸（CSS 像素，绘制时 × scale） */
const CLUSTER_SIZE = 48; // size-12
const CLUSTER_BADGE = 28; // size-7
const PIN_SIZE = 44; // size-11
const PIN_BADGE = 20; // size-5
const EMPTY_PIN_SIZE = 36; // size-9
const NOTE_PIN_HEIGHT = 28; // size-7，anchor=bottom
const ROUTE_DOT = 8; // size-2
/** 标注 pill 文字大小（CSS 像素），与屏幕上 text-[10px] 的 DOM 标签一致 */
const LABEL_FONT = 10;
/** 图钉 popup 卡片（与 photo-markers.tsx 的 rich popup 对应）：宽 w-60、图高 h-32、内边距 p-3 */
const POPUP_WIDTH = 240;
const POPUP_IMG_H = 128;
const POPUP_PAD = 12;
/** popup 锚点偏移，与 MarkerPopup 的 offset:16 一致 */
const POPUP_OFFSET = 16;
/** popup 备注最多行数，超出省略 */
const POPUP_NOTE_MAX_LINES = 4;

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

interface ThemeColors {
  primary: string;
  primaryForeground: string;
  background: string;
  popover: string;
  popoverForeground: string;
  mutedForeground: string;
  border: string;
}

function readThemeColors(): ThemeColors {
  const cs = getComputedStyle(document.documentElement);
  return {
    primary: cs.getPropertyValue("--primary").trim() || "#171717",
    primaryForeground:
      cs.getPropertyValue("--primary-foreground").trim() || "#fafafa",
    background: cs.getPropertyValue("--background").trim() || "#ffffff",
    popover: cs.getPropertyValue("--popover").trim() || "#ffffff",
    popoverForeground:
      cs.getPropertyValue("--popover-foreground").trim() || "#171717",
    mutedForeground:
      cs.getPropertyValue("--muted-foreground").trim() || "#737373",
    border: cs.getPropertyValue("--border").trim() || "#e5e5e5",
  };
}

/** 等 `load` 再等 `idle`；超时则按 partial 继续。settled 标志防 idle/超时竞态 */
function waitForTiles(map: MapLibreGL.Map): Promise<{ partial: boolean }> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (partial: boolean) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ partial });
    };
    map.once("load", () => {
      timer = setTimeout(() => done(true), TILE_TIMEOUT_MS);
      map.once("idle", () => done(false));
    });
    // load 之前就出错（比如 style 解析失败）不能干等
    map.once("error", () => done(true));
  });
}

/** 并发限流地解码缩略图；失败的条目跳过，调用方负责 close() */
async function loadBitmaps(photos: Photo[]): Promise<Map<string, ImageBitmap>> {
  const result = new Map<string, ImageBitmap>();
  let i = 0;
  async function worker() {
    while (i < photos.length) {
      const photo = photos[i++];
      try {
        result.set(photo.id, await createImageBitmap(photo.thumbBlob));
      } catch {
        // 单张解码失败不阻断导出，该位置退化为纯色圆
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(BITMAP_CONCURRENCY, photos.length) }, worker),
  );
  return result;
}

/** 圆形裁切 + object:cover 语义绘制位图，退化时画纯色圆 */
function drawCirclePhoto(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  bitmap: ImageBitmap | undefined,
  fallbackColor: string,
  alpha = 1,
) {
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  if (bitmap) {
    const scale = Math.max(size / bitmap.width, size / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(bitmap, x - w / 2, y - h / 2, w, h);
  } else {
    ctx.fillStyle = fallbackColor;
    ctx.fill();
  }
  ctx.restore();
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  text: string,
  colors: ThemeColors,
  fontScale: number,
) {
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 3 * fontScale;
  ctx.shadowOffsetY = 1 * fontScale;
  ctx.fillStyle = colors.primary;
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = colors.primaryForeground;
  ctx.font = `bold ${12 * fontScale}px ${FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5 * fontScale);
  ctx.restore();
}

/**
 * 线条终点箭头（对齐屏幕上 CSS 三角的 DOM 箭头）。
 * angle 为屏幕朝向（弧度，0 = 朝上，顺时针为正）。
 */
function drawArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: string,
  scale: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 2 * scale;
  ctx.shadowOffsetY = 1 * scale;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -6 * scale);
  ctx.lineTo(5 * scale, 5 * scale);
  ctx.lineTo(-5 * scale, 5 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * 圆角 pill 标签（对齐屏幕上 bg-background/90 + 彩色文字的 DOM 标签），
 * 用于路线长度 / 区域面积。(x, y) 为 pill 中心。
 */
function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  colors: ThemeColors,
  scale: number,
) {
  const fontSize = LABEL_FONT * scale;
  const padX = 4 * scale;
  const padY = 2 * scale;
  ctx.save();
  ctx.font = `bold ${fontSize}px ${FONT_STACK}`;
  const w = ctx.measureText(text).width + padX * 2;
  const h = fontSize + padY * 2;
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 2 * scale;
  ctx.shadowOffsetY = 1 * scale;
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = colors.background;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 3 * scale);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1 * scale;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5 * scale);
  ctx.restore();
}

/**
 * 水滴形 pin（对齐 lucide MapPin：viewBox 24，圆心 (12,10) r=8，尖端 (12,22)，内孔 r=3）
 * (tipX, tipY) 是尖端位置（anchor=bottom 语义）。
 */
function drawPinDrop(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  height: number,
  color: string,
) {
  const s = height / 24;
  const cx = tipX;
  const cy = tipY - 12 * s;
  const r = 8 * s;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 3 * s;
  ctx.shadowOffsetY = 1 * s;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  // 圆下方两侧收敛到尖端，近似 lucide 的水滴曲线
  ctx.moveTo(cx + r * Math.cos(Math.PI * 0.28), cy + r * Math.sin(Math.PI * 0.28));
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(cx - r * Math.cos(Math.PI * 0.28), cy + r * Math.sin(Math.PI * 0.28));
  ctx.closePath();
  ctx.fill();
  // 内孔：destination-out 打穿，透出底图
  ctx.shadowColor = "transparent";
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(cx, cy, 3 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 超出 maxWidth 时截断并加省略号（需先设置 ctx.font） */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) {
    t = t.slice(0, -1);
  }
  return t + "…";
}

/** 逐字符贪心换行（兼容无空格的中文），超过 maxLines 时末行省略（需先设置 ctx.font） */
function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    if (ch === "\n") {
      lines.push(line);
      line = "";
      continue;
    }
    if (line && ctx.measureText(line + ch).width > maxW) {
      lines.push(line);
      line = ch;
      if (lines.length > maxLines) break;
    } else {
      line += ch;
    }
  }
  if (line && lines.length <= maxLines) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = ellipsize(ctx, kept[maxLines - 1], maxW);
    return kept;
  }
  return lines;
}

interface PopupCardData {
  /** 顶部封面图（无照片的空图钉不传） */
  bitmap?: ImageBitmap;
  /** 日期等小字（大写风格，对应屏幕上 text-[11px] uppercase） */
  caption?: string;
  /** 标题（pin.name） */
  title?: string;
  /** 标注（pin.note） */
  note?: string;
}

/**
 * 图钉 popup 卡片（对齐屏幕上 MarkerPopup 的 rich popup：w-60、封面 h-32、p-3）。
 * (ax, ay) 为图钉锚点（canvas 像素）；默认画在锚点上方、尖端朝下，
 * 上方放不下时翻到下方；水平方向钳制在画布内。
 */
function drawPopupCard(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  scale: number,
  data: PopupCardData,
  colors: ThemeColors,
  canvas: HTMLCanvasElement,
) {
  const s = scale;
  const w = POPUP_WIDTH * s;
  const imgH = data.bitmap ? POPUP_IMG_H * s : 0;
  const pad = POPUP_PAD * s;
  const textW = w - pad * 2;

  // 先排版算高度：日期 11px / 标题 14px 半粗 / 备注 12px，行距对应屏幕 space-y-2
  const captionFont = `${11 * s}px ${FONT_STACK}`;
  const titleFont = `600 ${14 * s}px ${FONT_STACK}`;
  const noteFont = `${12 * s}px ${FONT_STACK}`;
  const rows: { text: string; font: string; color: string; height: number }[] = [];
  if (data.caption) {
    ctx.font = captionFont;
    rows.push({
      text: ellipsize(ctx, data.caption, textW),
      font: captionFont,
      color: colors.mutedForeground,
      height: 15 * s,
    });
  }
  if (data.title) {
    ctx.font = titleFont;
    rows.push({
      text: ellipsize(ctx, data.title, textW),
      font: titleFont,
      color: colors.popoverForeground,
      height: 18 * s,
    });
  }
  if (data.note) {
    ctx.font = noteFont;
    for (const line of wrapLines(ctx, data.note, textW, POPUP_NOTE_MAX_LINES)) {
      rows.push({ text: line, font: noteFont, color: colors.mutedForeground, height: 16 * s });
    }
  }
  const gap = 8 * s;
  const rowsH = rows.reduce((sum, r) => sum + r.height, 0) + (rows.length - 1) * gap;
  const h = imgH + (rows.length ? pad * 2 + rowsH : 0);

  // 位置：优先锚点上方（尖端朝下），放不下翻下方；水平钳制
  const margin = 8 * s;
  const cx = Math.min(Math.max(ax, w / 2 + margin), canvas.width - w / 2 - margin);
  const left = cx - w / 2;
  let top = ay - POPUP_OFFSET * s - h;
  let tipUp = false;
  if (top < margin) {
    top = ay + POPUP_OFFSET * s;
    tipUp = true;
  }

  ctx.save();
  // 卡片本体：圆角矩形 + 阴影 + 描边
  ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
  ctx.shadowBlur = 8 * s;
  ctx.shadowOffsetY = 2 * s;
  ctx.fillStyle = colors.popover;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 6 * s);
  ctx.fill();
  ctx.shadowColor = "transparent";

  // 封面图：裁进卡片圆角，object:cover 语义画顶部区域
  if (data.bitmap) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(left, top, w, h, 6 * s);
    ctx.clip();
    const bmp = data.bitmap;
    const coverScale = Math.max(w / bmp.width, imgH / bmp.height);
    const bw = bmp.width * coverScale;
    const bh = bmp.height * coverScale;
    ctx.drawImage(bmp, left + (w - bw) / 2, top + (imgH - bh) / 2, bw, bh);
    ctx.restore();
  }

  // 尖端小三角：从卡片边缘指向锚点
  const tipBase = Math.min(Math.max(ax, left + 12 * s), left + w - 12 * s);
  ctx.fillStyle = colors.popover;
  ctx.beginPath();
  if (tipUp) {
    ctx.moveTo(tipBase - 6 * s, top);
    ctx.lineTo(tipBase + 6 * s, top);
    ctx.lineTo(ax, ay + (POPUP_OFFSET - 8) * s);
  } else {
    ctx.moveTo(tipBase - 6 * s, top + h);
    ctx.lineTo(tipBase + 6 * s, top + h);
    ctx.lineTo(ax, ay - (POPUP_OFFSET - 8) * s);
  }
  ctx.closePath();
  ctx.fill();

  // 描边最后画，盖住图片边缘
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1 * s;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 6 * s);
  ctx.stroke();

  // 文字行
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  let y = top + imgH + pad;
  for (const row of rows) {
    ctx.font = row.font;
    ctx.fillStyle = row.color;
    ctx.fillText(row.text, left + pad, y);
    y += row.height + gap;
  }
  ctx.restore();
}

function drawAttribution(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  style: MapLibreGL.StyleSpecification,
  scale: number,
) {
  const seen = new Set<string>();
  for (const src of Object.values(style.sources ?? {})) {
    const attr = (src as { attribution?: string }).attribution;
    if (!attr) continue;
    // attribution 里带 <a> 标签，导出图只保留纯文本
    const text = attr.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (text) seen.add(text);
  }
  if (!seen.size) return;
  const text = [...seen].join(" · ");
  const fontSize = 11 * scale;
  ctx.save();
  ctx.font = `${fontSize}px ${FONT_STACK}`;
  const padX = 6 * scale;
  const padY = 3 * scale;
  const w = ctx.measureText(text).width + padX * 2;
  const h = fontSize + padY * 2;
  const x = canvas.width - w - 4 * scale;
  const y = canvas.height - h - 4 * scale;
  ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 3 * scale);
  ctx.fill();
  ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + h / 2);
  ctx.restore();
}

/**
 * 把主地图当前视口导出为 canvas：离屏渲染底图（WebGL），再手动合成 HTML 标记层
 * （照片/笔记/空图钉都是 DOM，canvas 抓不到，只能重画）。
 */
export async function renderViewportToCanvas(
  mainMap: MapLibreGL.Map,
  opts: {
    ratio: number;
    /** 地图上被隐藏的分组，导出与屏幕所见一致 */
    hiddenGroupIds: Set<string>;
    /** 标注显示开关，与屏幕上的 DOM 标签一致 */
    showRouteOrder: boolean;
    showRouteLength: boolean;
    showPolygonArea: boolean;
    /** 屏幕上打开着的图钉 popup，内容一并画进导出图 */
    openPopupPinIds: string[];
  },
): Promise<ExportRenderResult> {
  if (!mainMap.isStyleLoaded()) {
    throw new Error("地图样式还在加载，请稍候再试");
  }
  if (mainMap.isMoving()) {
    throw new Error("地图正在移动，请等它停下来再导出");
  }
  const style = mainMap.getStyle();
  if (!style) {
    throw new Error("拿不到当前地图样式，请稍候再试");
  }

  // 输出尺寸钳制：超 4096 边长自动降倍率，极端宽屏再乘 fit 兜底
  const container = mainMap.getContainer();
  const cssW = container.clientWidth;
  const cssH = container.clientHeight;
  let ratio = opts.ratio;
  while (ratio > 1 && (cssW * ratio > MAX_CANVAS_EDGE || cssH * ratio > MAX_CANVAS_EDGE)) {
    ratio -= 1;
  }
  const fit = Math.min(1, MAX_CANVAS_EDGE / cssW, MAX_CANVAS_EDGE / cssH);
  const scale = ratio * fit;
  const downgraded = ratio !== opts.ratio || fit < 1;

  // 隐藏容器：visibility:hidden 保留布局尺寸，MapLibre 渲染不依赖可见性
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${cssW}px;height:${cssH}px;visibility:hidden;pointer-events:none;`;
  document.body.appendChild(host);

  const offMap = new MapLibreGL.Map({
    container: host,
    style,
    center: mainMap.getCenter(),
    zoom: mainMap.getZoom(),
    bearing: mainMap.getBearing(),
    pitch: mainMap.getPitch(),
    pixelRatio: scale,
    interactive: false,
    attributionControl: false,
    renderWorldCopies: false,
    fadeDuration: 0,
    canvasContextAttributes: { preserveDrawingBuffer: true },
  });

  // 合成所需的全部数据与位图，finally 里统一释放
  const bitmaps: ImageBitmap[] = [];
  try {
    const { partial } = await waitForTiles(offMap);

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(cssW * scale);
    canvas.height = Math.round(cssH * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建绘图上下文");
    ctx.drawImage(offMap.getCanvas(), 0, 0, canvas.width, canvas.height);

    const colors = readThemeColors();
    const project = (lngLat: [number, number]) => {
      const p = offMap.project(lngLat);
      return { x: p.x * scale, y: p.y * scale };
    };
    const inView = (x: number, y: number, margin: number) =>
      x > -margin && y > -margin && x < canvas.width + margin && y < canvas.height + margin;

    const [pins, photos, notes, routes, drawings] = await Promise.all([
      db.pins.toArray(),
      db.photos.toArray(),
      db.notes.toArray(),
      db.routes.toArray(),
      db.drawings.toArray(),
    ]);
    // 与屏幕端一致：被隐藏分组的照片不导出，图钉显隐同一套规则
    const photosByPin = groupPhotosByPin(
      filterHiddenGroups(photos, opts.hiddenGroupIds),
    );
    const visiblePins = filterVisiblePins(
      pins,
      photosByPin,
      groupPhotosByPin(photos),
    );
    const photoById = new Map(photos.map((p) => [p.id, p]));

    // 聚类：与屏幕同一套参数（点集 + 整数 zoom 决定结果，bounds 只过滤），
    // 导出前已拒绝 isMoving，此时主地图静止，结果与屏幕一致
    const index = buildClusterIndex(visiblePins, photosByPin);
    const b = mainMap.getBounds();
    const clusters = index.getClusters(
      [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      Math.floor(mainMap.getZoom()),
    ) as ClusterOrPoint[];

    // 打开中的 popup：只导出仍然可见的图钉；封面与屏幕一致（newestFirst 第一张）
    const popupEntries = opts.openPopupPinIds.flatMap((pinId) => {
      const pin = visiblePins.find((p) => p.id === pinId);
      if (!pin) return [];
      const cover = newestFirst(photosByPin.get(pin.id) ?? [])[0] as Photo | undefined;
      return [{ pin, cover }];
    });

    // 预解码所有封面缩略图（并发限流）
    const coverIds = [
      ...new Set([
        ...clusters.map(
          (c) =>
            (c.properties as Supercluster.ClusterProperties & PointProps)
              .coverId,
        ),
        ...popupEntries.map((e) => e.cover?.id).filter((id): id is string => !!id),
      ]),
    ];
    const bitmapByPhotoId = await loadBitmaps(
      coverIds.map((id) => photoById.get(id)).filter((p): p is Photo => !!p),
    );
    bitmaps.push(...bitmapByPhotoId.values());

    // 1) 照片标记（聚类 + 单图钉），z 序与屏幕一致（在路线/绘制 WebGL 层之上）
    for (const c of clusters) {
      const [lng, lat] = c.geometry.coordinates;
      const props = c.properties as Supercluster.ClusterProperties & PointProps;
      const bitmap = bitmapByPhotoId.get(props.coverId);

      if (props.cluster) {
        const size = CLUSTER_SIZE * scale;
        const { x, y } = project([lng, lat]);
        if (!inView(x, y, size)) continue;
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
        ctx.shadowBlur = 6 * scale;
        ctx.shadowOffsetY = 2 * scale;
        drawCirclePhoto(ctx, x, y, size, bitmap, colors.background, 0.8);
        ctx.restore();
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
        ctx.stroke();
        drawBadge(
          ctx,
          x,
          y,
          CLUSTER_BADGE * scale,
          String(props.point_count_abbreviated),
          colors,
          scale,
        );
      } else {
        const size = PIN_SIZE * scale;
        const { x, y } = project([lng, lat]);
        if (!inView(x, y, size)) continue;
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
        ctx.shadowBlur = 4 * scale;
        ctx.shadowOffsetY = 2 * scale;
        drawCirclePhoto(ctx, x, y, size, bitmap, colors.background);
        ctx.restore();
        ctx.strokeStyle = colors.background;
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
        ctx.stroke();
        if (props.count > 1) {
          // DOM 里角标 absolute -right-1 -bottom-1，相对圆心偏移 (+16, +16) CSS px
          drawBadge(
            ctx,
            x + 16 * scale,
            y + 16 * scale,
            PIN_BADGE * scale,
            String(props.count),
            colors,
            scale * (10 / 12),
          );
        }
      }
    }

    // 2) 空图钉：虚线圆 + 小 pin 图标
    for (const pin of visiblePins) {
      if (photosByPin.get(pin.id)?.length) continue;
      const size = EMPTY_PIN_SIZE * scale;
      const { x, y } = project([pin.lng, pin.lat]);
      if (!inView(x, y, size)) continue;
      ctx.save();
      ctx.fillStyle = colors.background;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 2 * scale;
      ctx.setLineDash([4 * scale, 3 * scale]);
      ctx.stroke();
      ctx.restore();
      // 圆心处的小 pin（size-4），anchor 语义不适用，取图标视觉中心
      drawPinDrop(ctx, x, y + 6 * scale, 16 * scale, colors.primary);
    }

    // 3) 笔记：图钉类画水滴形 pin（anchor=bottom，project 点是尖端）；
    //    文字类直接画文字（anchor=center，白色描边对应屏幕端 textShadow 光晕）
    for (const note of notes) {
      const { x, y } = project([note.lng, note.lat]);
      if (note.kind === "text") {
        const label = note.text.trim() || "文字";
        if (!inView(x, y, 80 * scale)) continue;
        ctx.save();
        ctx.font = `bold ${(note.fontSize ?? 14) * scale}px ${note.fontFamily ?? FONT_STACK}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (note.bgColor) {
          // 背景圆角矩形，padding 对应屏幕端 px-1.5 py-0.5
          const w = ctx.measureText(label).width;
          const h = (note.fontSize ?? 14) * scale;
          const padX = 6 * scale;
          const padY = 2 * scale;
          ctx.globalAlpha = note.bgOpacity ?? 1;
          ctx.fillStyle = note.bgColor;
          ctx.beginPath();
          ctx.roundRect(
            x - w / 2 - padX,
            y - h / 2 - padY,
            w + padX * 2,
            h + padY * 2,
            6 * scale,
          );
          ctx.fill();
          ctx.globalAlpha = 1;
        } else {
          // 无背景时用白色描边作光晕（对应屏幕端 textShadow）
          ctx.lineWidth = 3 * scale;
          ctx.strokeStyle = "#fff";
          ctx.strokeText(label, x, y);
        }
        ctx.fillStyle = note.color;
        ctx.fillText(label, x, y);
        ctx.restore();
        continue;
      }
      if (!inView(x, y, NOTE_PIN_HEIGHT * scale)) continue;
      drawPinDrop(ctx, x, y, NOTE_PIN_HEIGHT * scale, note.color);
    }

    // 4) 路线途经点：小圆点；序号按开关（与屏幕 DOM 标签一致）
    for (const route of routes) {
      route.waypoints.forEach(([lng, lat], i) => {
        const size = ROUTE_DOT * scale;
        const { x, y } = project([lng, lat]);
        if (!inView(x, y, size)) return;
        ctx.save();
        ctx.fillStyle = route.color;
        ctx.strokeStyle = colors.background;
        ctx.lineWidth = 1 * scale;
        ctx.beginPath();
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (opts.showRouteOrder) {
          const label = String(i + 1);
          ctx.font = `bold ${10 * scale}px ${FONT_STACK}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 3 * scale;
          ctx.strokeStyle = colors.background;
          ctx.strokeText(label, x + 5 * scale, y - 3 * scale);
          ctx.fillStyle = route.color;
          ctx.fillText(label, x + 5 * scale, y - 3 * scale);
        }
        ctx.restore();
      });
    }

    // 5) 线条终点箭头：朝向用投影坐标算，与屏幕 DOM 箭头一致
    for (const drawing of drawings) {
      if (drawing.kind !== "line" || !drawing.arrow) continue;
      const n = drawing.coordinates.length;
      if (n < 2) continue;
      const pa = project(drawing.coordinates[n - 2]);
      const pb = project(drawing.coordinates[n - 1]);
      if (!inView(pb.x, pb.y, 20 * scale)) continue;
      drawArrow(
        ctx,
        pb.x,
        pb.y,
        Math.atan2(pb.x - pa.x, -(pb.y - pa.y)),
        drawing.color,
        scale,
      );
    }

    // 6) 路线长度标签：路径中点 pill，按开关（区域顶点不画端点圆点）
    if (opts.showRouteLength) {
      for (const route of routes) {
        // 路网规划的路线按完整路径算长度/中点，途经点只是锚点
        const path = route.path ?? route.waypoints;
        if (path.length < 2) continue;
        const { x, y } = project(pathMidpoint(path));
        if (!inView(x, y, 40 * scale)) continue;
        drawPillLabel(
          ctx,
          x,
          y,
          formatLength(pathLengthMeters(path)),
          route.color,
          colors,
          scale,
        );
      }
    }

    // 7) 区域面积标签：顶点质心 pill，按开关
    if (opts.showPolygonArea) {
      for (const drawing of drawings) {
        if (drawing.kind !== "polygon") continue;
        const { x, y } = project(ringCentroid(drawing.coordinates));
        if (!inView(x, y, 40 * scale)) continue;
        drawPillLabel(
          ctx,
          x,
          y,
          formatArea(polygonAreaSquareMeters(drawing.coordinates)),
          drawing.color,
          colors,
          scale,
        );
      }
    }

    // 7.5) 打开中的图钉 popup：浮在所有标记之上，与屏幕所见一致
    for (const { pin, cover } of popupEntries) {
      const { x, y } = project([pin.lng, pin.lat]);
      const pinPhotos = photosByPin.get(pin.id) ?? [];
      if (!inView(x, y, POPUP_WIDTH * scale)) continue;
      drawPopupCard(
        ctx,
        x,
        y,
        scale,
        {
          bitmap: cover ? bitmapByPhotoId.get(cover.id) : undefined,
          caption: cover
            ? `${dateFmt.format(new Date(cover.takenAt))}${pinPhotos.length > 1 ? ` · 共 ${pinPhotos.length} 张` : ""}`
            : undefined,
          title: pin.name?.trim() || (cover ? undefined : "空图钉"),
          // 备注与屏幕一致取照片备注；空图钉退回到 AI 建钉时写入的 pin.note
          note: cover
            ? cover.note?.trim() || undefined
            : pin.note?.trim() || undefined,
        },
        colors,
        canvas,
      );
    }

    // 8) attribution：CARTO/OSM/Esri 条款要求，右下角
    drawAttribution(ctx, canvas, style, scale);

    return { canvas, partial, ratio: scale, downgraded };
  } finally {
    for (const bmp of bitmaps) bmp.close();
    offMap.remove();
    host.remove();
  }
}
