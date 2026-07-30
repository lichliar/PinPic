import {
  db,
  type Album,
  type Drawing,
  type MapNote,
  type Photo,
  type Pin,
  type TravelRoute,
} from "@/lib/db";
import { getCurrentWorkspace } from "@/lib/workspaces";

/**
 * 自包含交互式 HTML 查看器导出：
 * 当前项目全部 6 张表内嵌进单个 HTML（照片为 base64 data URL），
 * MapLibre GL / supercluster / 底图瓦片走 CDN；CDN 或瓦片加载失败时
 * 生成的页面自身降级为"相对位置散点 + 照片列表 + 备注列表"视图。
 */

/** 内嵌到 HTML 的照片：Blob 转为 data URL，其余字段原样保留 */
type ExportPhoto = Omit<Photo, "blob" | "thumbBlob"> & {
  dataUrl: string;
  thumbDataUrl: string;
};

interface HtmlExportData {
  app: "pinpic";
  exportedAt: number;
  workspace: string;
  pins: Pin[];
  albums: Album[];
  photos: ExportPhoto[];
  notes: MapNote[];
  routes: TravelRoute[];
  drawings: Drawing[];
}

/** FileReader.readAsDataURL 内部即分块编码，大 Blob 不会栈溢出 */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("照片编码失败"));
    reader.readAsDataURL(blob);
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 导出生成并下载 pinpic-export-YYYYMMDD.html */
export async function exportHtmlViewer(): Promise<void> {
  const [pins, albums, photos, notes, routes, drawings] = await Promise.all([
    db.pins.toArray(),
    db.albums.toArray(),
    db.photos.toArray(),
    db.notes.toArray(),
    db.routes.toArray(),
    db.drawings.toArray(),
  ]);

  const exportPhotos: ExportPhoto[] = await Promise.all(
    photos.map(async ({ blob, thumbBlob, ...rest }) => ({
      ...rest,
      dataUrl: await blobToDataUrl(blob),
      thumbDataUrl: await blobToDataUrl(thumbBlob),
    })),
  );

  const data: HtmlExportData = {
    app: "pinpic",
    exportedAt: Date.now(),
    workspace: getCurrentWorkspace().name,
    pins,
    albums,
    photos: exportPhotos,
    notes,
    routes,
    drawings,
  };

  const html = buildHtml(data);
  const out = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(out);
  const a = document.createElement("a");
  const d = new Date(data.exportedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  a.href = url;
  a.download = `pinpic-export-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function buildHtml(data: HtmlExportData): string {
  // 转义所有 "<"（含 </script>），防止 JSON 提前闭合脚本标签
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const timeStr = new Date(data.exportedAt).toLocaleString("zh-CN");
  const meta = `项目「${escapeHtml(data.workspace)}」 · 导出于 ${timeStr}`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<script>
// 首屏渲染前按系统偏好设定主题，避免闪烁
(function () {
  var t = 'light';
  try { if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) t = 'dark'; } catch (e) {}
  document.documentElement.setAttribute('data-theme', t);
})();
</script>
<title>Pinpic 地图相册 · ${escapeHtml(timeStr)}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css" />
<style>
  :root {
    --bg: #f4f4f5; --panel: #ffffff; --border: #e4e4e7; --text: #18181b;
    --muted: #71717a; --faint: #a1a1aa; --chip-border: #d4d4d8; --thumb-bg: #e4e4e7;
  }
  [data-theme="dark"] {
    --bg: #18181b; --panel: #27272a; --border: #3f3f46; --text: #f4f4f5;
    --muted: #a1a1aa; --faint: #71717a; --chip-border: #52525b; --thumb-bg: #3f3f46;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { margin: 0; height: 100%; }
  body { display: flex; flex-direction: column; background: var(--bg); color: var(--text);
    font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px;
    background: var(--panel); border-bottom: 1px solid var(--border); }
  header .title { font-weight: 700; }
  header .meta { color: var(--muted); font-size: 12px; }
  .spacer { flex: 1; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .chips .chips-label { font-size: 12px; color: var(--faint); }
  .chip { border: 1px solid var(--chip-border); background: var(--panel); color: var(--text);
    border-radius: 999px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
  .chip.active { background: var(--text); color: var(--panel); border-color: var(--text); }
  #main { flex: 1; display: flex; min-height: 0; }
  #sidebar { width: 220px; flex-shrink: 0; overflow-y: auto; background: var(--panel);
    border-right: 1px solid var(--border); padding: 8px; }
  #sidebar h3, #fallback h3 { margin: 8px 0 6px; font-size: 13px; }
  #sidebar .empty-note { color: var(--faint); font-size: 12px; }
  .thumb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .thumb-grid img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; cursor: pointer; }
  #map-wrap { flex: 1; position: relative; min-width: 0; }
  #map { position: absolute; inset: 0; }
  .marker-wrap { cursor: pointer; }
  .marker-inner { position: relative; }
  .photo-marker { width: 44px; height: 44px; border-radius: 50%; border: 2px solid #fff;
    object-fit: cover; box-shadow: 0 1px 4px rgba(0,0,0,.4); background: var(--thumb-bg); display: block; }
  .photo-marker:hover { transform: scale(1.08); }
  .cluster-marker { width: 52px; height: 52px; opacity: .85; }
  .count-badge { position: absolute; right: -4px; bottom: -4px; min-width: 18px; height: 18px;
    border-radius: 9px; background: #2563eb; color: #fff; font-size: 10px; font-weight: 700;
    display: flex; align-items: center; justify-content: center; padding: 0 4px;
    box-shadow: 0 1px 3px rgba(0,0,0,.4); }
  .note-marker { width: 16px; height: 16px; border-radius: 50%; border: 2px solid #fff;
    box-shadow: 0 1px 3px rgba(0,0,0,.5); cursor: pointer; }
  .empty-pin { width: 30px; height: 30px; border-radius: 50%; border: 2px dashed #2563eb;
    background: var(--panel); color: #2563eb; display: flex; align-items: center;
    justify-content: center; font-size: 14px; }
  #fallback { position: absolute; inset: 0; overflow-y: auto; background: var(--bg); padding: 16px; }
  #fallback .photo-wall { display: grid; grid-template-columns: repeat(auto-fill, 96px); gap: 6px; }
  #fallback .photo-wall img { width: 96px; height: 96px; object-fit: cover; border-radius: 8px; cursor: pointer; }
  #scatter { position: relative; height: 420px; border: 1px solid var(--chip-border); border-radius: 8px;
    background: var(--panel); overflow: hidden; margin-bottom: 16px; }
  #scatter img { position: absolute; width: 40px; height: 40px; border-radius: 50%;
    border: 2px solid #fff; object-fit: cover; box-shadow: 0 1px 4px rgba(0,0,0,.4);
    cursor: pointer; transform: translate(-50%, -50%); }
  #scatter .scatter-note { position: absolute; width: 14px; height: 14px; border-radius: 50%;
    border: 2px solid #fff; box-shadow: 0 1px 3px rgba(0,0,0,.5); transform: translate(-50%, -50%); }
  #fallback ul { margin: 4px 0 12px; padding-left: 18px; font-size: 13px; }
  #notice { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 10;
    background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; font-size: 12px;
    padding: 4px 10px; border-radius: 6px; max-width: 90%; }
  #lightbox { position: fixed; inset: 0; z-index: 50; background: rgba(0,0,0,.85);
    display: flex; align-items: center; justify-content: center; }
  #lb-img { max-width: 88vw; max-height: 82vh; border-radius: 4px; }
  #lb-caption { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%);
    background: rgba(0,0,0,.6); color: #fff; padding: 8px 14px; border-radius: 8px;
    font-size: 13px; max-width: 80vw; text-align: center; }
  .lb-btn { position: absolute; top: 50%; transform: translateY(-50%); background: rgba(255,255,255,.15);
    color: #fff; border: none; font-size: 28px; padding: 8px 14px; cursor: pointer; border-radius: 8px; }
  .lb-btn:hover { background: rgba(255,255,255,.3); }
  #lb-prev { left: 12px; }
  #lb-next { right: 12px; }
  #lb-close { position: absolute; top: 12px; right: 16px; background: none; border: none;
    color: #fff; font-size: 28px; cursor: pointer; }
  #empty-tip { margin: auto; padding: 40px; text-align: center; color: var(--muted); }
  .maplibregl-popup-content { font-size: 13px; max-width: 260px; }
  /* 图钉 rich popup（复刻应用内样式：宽 240 / 封面高 128 / 内容 padding 12） */
  .pin-popup .maplibregl-popup-content { padding: 0; width: 240px; max-width: 240px;
    border-radius: 8px; background: var(--panel); color: var(--text);
    box-shadow: 0 4px 16px rgba(0,0,0,.25); }
  .pin-popup .maplibregl-popup-close-button { color: var(--text); width: 20px; height: 20px;
    line-height: 18px; border-radius: 4px; background: var(--panel); opacity: .85; margin: 2px; }
  .pin-popup.maplibregl-popup-anchor-bottom .maplibregl-popup-tip,
  .pin-popup.maplibregl-popup-anchor-bottom-left .maplibregl-popup-tip,
  .pin-popup.maplibregl-popup-anchor-bottom-right .maplibregl-popup-tip { border-top-color: var(--panel); }
  .pin-popup.maplibregl-popup-anchor-top .maplibregl-popup-tip,
  .pin-popup.maplibregl-popup-anchor-top-left .maplibregl-popup-tip,
  .pin-popup.maplibregl-popup-anchor-top-right .maplibregl-popup-tip { border-bottom-color: var(--panel); }
  .pin-popup.maplibregl-popup-anchor-left .maplibregl-popup-tip { border-right-color: var(--panel); }
  .pin-popup.maplibregl-popup-anchor-right .maplibregl-popup-tip { border-left-color: var(--panel); }
  .pin-card-cover { width: 100%; height: 128px; object-fit: cover; display: block;
    border-radius: 8px 8px 0 0; background: var(--thumb-bg); cursor: pointer; }
  .pin-card-empty { height: 128px; display: flex; align-items: center; justify-content: center;
    background: var(--thumb-bg); color: var(--muted); font-size: 12px; border-radius: 8px 8px 0 0; }
  .pin-card-strip { display: flex; gap: 4px; overflow-x: auto; padding: 6px;
    border-bottom: 1px solid var(--border); }
  .pin-card-strip img { width: 40px; height: 40px; object-fit: cover; border-radius: 4px;
    cursor: pointer; opacity: .6; flex-shrink: 0; }
  .pin-card-strip img.active { opacity: 1; outline: 2px solid #2563eb; }
  .pin-card-body { padding: 12px; }
  .pin-card-caption { margin: 0 0 8px; font-size: 11px; color: var(--muted);
    text-transform: uppercase; letter-spacing: .04em; font-weight: 500; }
  .pin-card-title { margin: 0; font-size: 14px; font-weight: 600; }
  .pin-card-note { margin: 2px 0 0; font-size: 12px; color: var(--muted);
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .pin-card-actions { display: flex; justify-content: flex-end; padding-top: 8px; }
  .pin-card-actions button { border: 1px solid var(--chip-border); background: var(--bg);
    color: var(--text); border-radius: 6px; padding: 4px 12px; font-size: 12px; cursor: pointer; }
</style>
</head>
<body>
<header>
  <span class="title">📍 Pinpic 地图相册</span>
  <span class="meta">${meta}</span>
  <span class="spacer"></span>
  <button class="chip" id="sidebar-toggle" type="button">📷 照片</button>
  <div class="chips" id="album-chips"><span class="chips-label">相册</span></div>
  <div class="chips" id="basemap-chips"><span class="chips-label">底图</span></div>
  <button class="chip" id="theme-toggle" type="button">🌙 深色</button>
</header>
<div id="main">
  <aside id="sidebar" hidden></aside>
  <div id="map-wrap">
    <div id="map"></div>
    <div id="fallback" hidden></div>
    <div id="notice" hidden></div>
  </div>
</div>
<div id="lightbox" hidden>
  <button id="lb-close" aria-label="关闭">×</button>
  <button class="lb-btn" id="lb-prev" aria-label="上一张">‹</button>
  <img id="lb-img" alt="照片" />
  <button class="lb-btn" id="lb-next" aria-label="下一张">›</button>
  <div id="lb-caption"></div>
</div>
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js" onerror="window.__cdnFail=true"></script>
<script src="https://cdn.jsdelivr.net/npm/supercluster@8.0.1/dist/supercluster.min.js" onerror="window.__cdnFail=true"></script>
<script id="pinpic-data" type="application/json">${json}</script>
<script>
(function () {
  'use strict';
  var DATA = JSON.parse(document.getElementById('pinpic-data').textContent);
  var pins = DATA.pins || [];
  var albums = DATA.albums || [];
  var photos = DATA.photos || [];
  var notes = DATA.notes || [];
  var routes = DATA.routes || [];
  var drawings = DATA.drawings || [];

  var pinById = {};
  pins.forEach(function (p) { pinById[p.id] = p; });
  var photoById = {};
  photos.forEach(function (p) { photoById[p.id] = p; });

  var currentAlbum = null;

  function fmtDate(ts) {
    return new Date(ts).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  function visiblePhotos() {
    // currentAlbum 为 null 表示"未分类"（albumId 为 null），没有"全部"选项
    return photos.filter(function (p) { return p.albumId === currentAlbum; });
  }

  function photosOfPin(pinId) {
    return visiblePhotos()
      .filter(function (p) { return p.pinId === pinId; })
      .sort(function (a, b) { return b.takenAt - a.takenAt; });
  }

  // ---- 零数据提示 ----
  if (!pins.length && !photos.length && !notes.length && !routes.length && !drawings.length) {
    document.getElementById('main').innerHTML =
      '<div id="empty-tip"><h2>此导出没有任何数据</h2><p>该项目还没有照片、图钉或标注。</p></div>';
    initThemeToggle();
    return;
  }

  // ---- Lightbox ----
  var lbEl = document.getElementById('lightbox');
  var lbList = [];
  var lbIndex = 0;

  function openLightbox(list, index) {
    if (!list.length) return;
    lbList = list;
    lbIndex = index || 0;
    renderLightbox();
    lbEl.hidden = false;
  }

  function renderLightbox() {
    var p = lbList[lbIndex];
    document.getElementById('lb-img').src = p.dataUrl;
    var pin = p.pinId ? pinById[p.pinId] : null;
    var parts = [];
    if (pin && pin.name) parts.push(pin.name);
    parts.push(fmtDate(p.takenAt));
    if (p.note) parts.push(p.note);
    if (lbList.length > 1) parts.push('第 ' + (lbIndex + 1) + ' / ' + lbList.length + ' 张');
    document.getElementById('lb-caption').textContent = parts.join(' · ');
    var multi = lbList.length > 1;
    document.getElementById('lb-prev').style.display = multi ? '' : 'none';
    document.getElementById('lb-next').style.display = multi ? '' : 'none';
  }

  function closeLightbox() { lbEl.hidden = true; }
  function stepLightbox(d) {
    if (lbList.length < 2) return;
    lbIndex = (lbIndex + d + lbList.length) % lbList.length;
    renderLightbox();
  }

  document.getElementById('lb-close').onclick = closeLightbox;
  document.getElementById('lb-prev').onclick = function () { stepLightbox(-1); };
  document.getElementById('lb-next').onclick = function () { stepLightbox(1); };
  lbEl.onclick = function (e) { if (e.target === lbEl) closeLightbox(); };
  document.addEventListener('keydown', function (e) {
    if (lbEl.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') stepLightbox(-1);
    else if (e.key === 'ArrowRight') stepLightbox(1);
  });

  // ---- 图钉 rich popup（复刻应用内样式：封面 + 缩略图条 + 标题/备注 + 查看） ----
  function openPinPopup(pin, list) {
    if (!map || mapFailed) return;
    if (popup) popup.remove();
    var idx = 0;
    var root = document.createElement('div');
    root.className = 'pin-card';

    function render() {
      root.innerHTML = '';
      var cur = list[idx];
      if (cur) {
        var cover = document.createElement('img');
        cover.className = 'pin-card-cover';
        cover.src = cur.thumbDataUrl;
        cover.alt = pin.name || cur.originalName || '照片';
        cover.onclick = function () { openLightbox(list, idx); };
        root.appendChild(cover);
      } else {
        var ph = document.createElement('div');
        ph.className = 'pin-card-empty';
        ph.textContent = '暂无照片';
        root.appendChild(ph);
      }
      if (list.length > 1) {
        var strip = document.createElement('div');
        strip.className = 'pin-card-strip';
        list.forEach(function (p, i) {
          var t = document.createElement('img');
          t.src = p.thumbDataUrl;
          t.alt = p.originalName || '照片';
          t.className = i === idx ? 'active' : '';
          t.onclick = function () { idx = i; render(); };
          strip.appendChild(t);
        });
        root.appendChild(strip);
      }
      var body = document.createElement('div');
      body.className = 'pin-card-body';
      if (cur) {
        var cap = document.createElement('p');
        cap.className = 'pin-card-caption';
        cap.textContent = fmtDate(cur.takenAt) +
          (list.length > 1 ? ' · 第 ' + (idx + 1) + ' / ' + list.length + ' 张' : '');
        body.appendChild(cap);
      }
      var note = (cur && cur.note && cur.note.trim()) || (pin.note && pin.note.trim()) || '';
      if (pin.name) {
        var h = document.createElement('h3');
        h.className = 'pin-card-title';
        h.textContent = pin.name;
        body.appendChild(h);
      }
      if (note) {
        var np = document.createElement('p');
        np.className = 'pin-card-note';
        np.textContent = note;
        body.appendChild(np);
      }
      if (cur) {
        var row = document.createElement('div');
        row.className = 'pin-card-actions';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '查看';
        btn.onclick = function () { openLightbox(list, idx); };
        row.appendChild(btn);
        body.appendChild(row);
      }
      root.appendChild(body);
    }
    render();
    popup = new maplibregl.Popup({
      closeButton: true,
      maxWidth: 'none',
      offset: 16,
      className: 'pin-popup'
    })
      .setLngLat([pin.lng, pin.lat])
      .setDOMContent(root)
      .addTo(map);
  }

  // ---- 侧栏：默认折叠，头部「照片」按钮开关 ----
  function initSidebarToggle() {
    var btn = document.getElementById('sidebar-toggle');
    var el = document.getElementById('sidebar');
    if (!btn || !el) return;
    btn.onclick = function () {
      el.hidden = !el.hidden;
      btn.classList.toggle('active', !el.hidden);
      // 侧栏显隐改变地图容器尺寸，需要通知 maplibre 重排
      if (map && mapReady && !mapFailed) map.resize();
    };
  }

  // ---- 侧栏：当前选中相册的照片 ----
  function currentAlbumName() {
    if (currentAlbum == null) return '未分类';
    var a = albums.find(function (x) { return x.id === currentAlbum; });
    return a ? a.name : '未分类';
  }

  function renderSidebar() {
    var el = document.getElementById('sidebar');
    el.innerHTML = '';
    var list = visiblePhotos().sort(function (a, b) { return b.takenAt - a.takenAt; });
    var h = document.createElement('h3');
    h.textContent = currentAlbumName() + '（' + list.length + ' 张）';
    el.appendChild(h);
    if (!list.length) {
      var tip = document.createElement('p');
      tip.className = 'empty-note';
      tip.textContent = '这个相册还没有照片';
      el.appendChild(tip);
      return;
    }
    var grid = document.createElement('div');
    grid.className = 'thumb-grid';
    list.forEach(function (p, i) {
      var img = document.createElement('img');
      img.src = p.thumbDataUrl;
      img.alt = p.originalName || '照片';
      img.title = p.originalName || '';
      img.loading = 'lazy';
      img.onclick = function () {
        openLightbox(list, i);
        // 已定位的照片：地图顺便飞到对应图钉
        var pin = p.pinId ? pinById[p.pinId] : null;
        if (pin && map && mapReady && !mapFailed) {
          map.easeTo({ center: [pin.lng, pin.lat], zoom: Math.max(map.getZoom(), 14), duration: 500 });
        }
      };
      grid.appendChild(img);
    });
    el.appendChild(grid);
  }

  // ---- 降级视图：纯色背景 + 相对位置散点 + 照片/备注列表 ----
  var mapFailed = false;

  function notice(text) {
    var n = document.getElementById('notice');
    n.textContent = text;
    n.hidden = false;
  }

  function showFallback(reason) {
    if (mapFailed) return;
    mapFailed = true;
    document.getElementById('map').style.display = 'none';
    document.getElementById('fallback').hidden = false;
    if (reason) notice(reason);
    renderFallback();
  }

  function renderFallback() {
    var fb = document.getElementById('fallback');
    fb.innerHTML = '';
    var located = pins.filter(function (pin) { return photosOfPin(pin.id).length > 0; });
    if (located.length) {
      var h = document.createElement('h3');
      h.textContent = '照片分布（按经纬度相对位置，非真实地图）';
      fb.appendChild(h);
      var lngs = located.map(function (p) { return p.lng; });
      var lats = located.map(function (p) { return p.lat; });
      var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
      var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
      var spanLng = maxLng - minLng || 1, spanLat = maxLat - minLat || 1;
      var sc = document.createElement('div');
      sc.id = 'scatter';
      located.forEach(function (pin) {
        var list = photosOfPin(pin.id);
        var img = document.createElement('img');
        img.src = list[0].thumbDataUrl;
        img.title = pin.name || '';
        img.style.left = (8 + ((pin.lng - minLng) / spanLng) * 84) + '%';
        img.style.top = (8 + ((maxLat - pin.lat) / spanLat) * 84) + '%';
        img.onclick = function () { openLightbox(list, 0); };
        sc.appendChild(img);
      });
      notes.forEach(function (n) {
        if (n.lng < minLng || n.lng > maxLng || n.lat < minLat || n.lat > maxLat) return;
        var dot = document.createElement('div');
        dot.className = 'scatter-note';
        dot.style.background = n.color || '#f59e0b';
        dot.title = n.text;
        dot.style.left = (8 + ((n.lng - minLng) / spanLng) * 84) + '%';
        dot.style.top = (8 + ((maxLat - n.lat) / spanLat) * 84) + '%';
        sc.appendChild(dot);
      });
      fb.appendChild(sc);
    }
    var all = visiblePhotos().sort(function (a, b) { return b.takenAt - a.takenAt; });
    if (all.length) {
      var h2 = document.createElement('h3');
      h2.textContent = currentAlbumName() + '照片（' + all.length + '）';
      fb.appendChild(h2);
      var wall = document.createElement('div');
      wall.className = 'photo-wall';
      all.forEach(function (p, i) {
        var img = document.createElement('img');
        img.src = p.thumbDataUrl;
        img.alt = p.originalName || '照片';
        img.loading = 'lazy';
        img.onclick = function () { openLightbox(all, i); };
        wall.appendChild(img);
      });
      fb.appendChild(wall);
    }
    if (notes.length) {
      var h3 = document.createElement('h3');
      h3.textContent = '备注（' + notes.length + '）';
      fb.appendChild(h3);
      var ul = document.createElement('ul');
      notes.forEach(function (n) {
        var li = document.createElement('li');
        li.textContent = n.text;
        li.style.color = n.color || '';
        ul.appendChild(li);
      });
      fb.appendChild(ul);
    }
    if (routes.length) {
      var h4 = document.createElement('h3');
      h4.textContent = '路线（' + routes.length + '）';
      fb.appendChild(h4);
      var ul2 = document.createElement('ul');
      routes.forEach(function (r) {
        var li = document.createElement('li');
        li.textContent = r.name + '（' + r.waypoints.length + ' 个途经点）';
        ul2.appendChild(li);
      });
      fb.appendChild(ul2);
    }
  }

  // ---- 底图（与应用内 basemaps.ts 一致，共四种） ----
  // "默认（跟随主题）"：浅色 = CARTO positron，深色 = CARTO dark-matter
  var CARTO_STYLES = {
    light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
  };
  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }
  var STYLES = {
    osm3d: 'https://tiles.openfreemap.org/styles/liberty',
    osm: {
      version: 8,
      sources: {
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 19,
          attribution: '© OpenStreetMap contributors'
        }
      },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
    },
    satellite: {
      version: 8,
      sources: {
        imagery: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 19,
          attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'
        },
        labels: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 19
        }
      },
      layers: [
        { id: 'imagery', type: 'raster', source: 'imagery' },
        { id: 'labels', type: 'raster', source: 'labels' }
      ]
    }
  };
  var BASEMAPS = [
    { id: 'carto', label: '默认（跟随主题）' },
    { id: 'osm', label: 'OpenStreetMap' },
    { id: 'osm3d', label: 'OpenStreetMap 3D' },
    { id: 'satellite', label: '卫星影像' }
  ];

  var map = null;
  var mapReady = false;
  var clusterIndex = null;
  var clusterMarkers = [];
  var noteMarkers = [];
  var emptyPinMarkers = [];
  var arrowMarkers = [];
  var popup = null;
  var currentBasemap = 'carto';

  function basemapStyle(id) {
    return id === 'carto' ? CARTO_STYLES[currentTheme()] : STYLES[id];
  }

  function renderBasemapChips() {
    var box = document.getElementById('basemap-chips');
    BASEMAPS.forEach(function (b, i) {
      var btn = document.createElement('button');
      btn.className = 'chip' + (i === 0 ? ' active' : '');
      btn.textContent = b.label;
      btn.onclick = function () {
        if (mapFailed || !map) return;
        Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (c) {
          c.classList.remove('active');
        });
        btn.classList.add('active');
        currentBasemap = b.id;
        map.setStyle(basemapStyle(b.id));
        map.once('style.load', addVectorLayers);
      };
      box.appendChild(btn);
    });
  }

  // ---- 主题切换：UI 配色走 CSS 变量；仅"默认（跟随主题）"底图随之换深浅 ----
  function initThemeToggle() {
    var btn = document.getElementById('theme-toggle');
    function render() {
      btn.textContent = currentTheme() === 'dark' ? '☀️ 浅色' : '🌙 深色';
    }
    btn.onclick = function () {
      document.documentElement.setAttribute(
        'data-theme',
        currentTheme() === 'dark' ? 'light' : 'dark'
      );
      render();
      if (currentBasemap === 'carto' && map && !mapFailed) {
        map.setStyle(basemapStyle('carto'));
        map.once('style.load', addVectorLayers);
      }
    };
    render();
  }

  // ---- 相册筛选 ----
  function renderAlbumChips() {
    var box = document.getElementById('album-chips');
    box.querySelectorAll('.chip').forEach(function (c) { c.remove(); });
    function add(label, id) {
      var b = document.createElement('button');
      b.className = 'chip' + (currentAlbum === id ? ' active' : '');
      b.textContent = label;
      b.onclick = function () { currentAlbum = id; renderAlbumChips(); refresh(); };
      box.appendChild(b);
    }
    add('未分类', null);
    albums.forEach(function (a) { add(a.name, a.id); });
  }

  function refresh() {
    renderSidebar();
    if (mapFailed) { renderFallback(); return; }
    if (mapReady) rebuildClusters();
  }

  // ---- 照片图钉 + supercluster 聚类 ----
  function rebuildClusters() {
    clusterMarkers.forEach(function (m) { m.remove(); });
    clusterMarkers = [];
    emptyPinMarkers.forEach(function (m) { m.remove(); });
    emptyPinMarkers = [];
    var features = [];
    pins.forEach(function (pin) {
      var list = photosOfPin(pin.id);
      if (!list.length) {
        // 空图钉：仅显示当前相册的，虚线小圆点
        if (pin.albumId !== currentAlbum) return;
        var el = document.createElement('div');
        el.className = 'empty-pin';
        el.textContent = '📌';
        el.title = pin.name || '空图钉';
        var mk = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([pin.lng, pin.lat]).addTo(map);
        el.addEventListener('click', function (e) {
          // 必须阻止冒泡：marker 在 canvasContainer 内，click 冒泡会触发地图 click，
          // popup 的 closeOnClick 会把刚打开的 popup 立刻关掉（同 renderNoteMarkers）
          e.stopPropagation();
          openPinPopup(pin, []);
        });
        emptyPinMarkers.push(mk);
        return;
      }
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] },
        properties: { pinId: pin.id, coverId: list[0].id, count: list.length }
      });
    });
    clusterIndex = new Supercluster({ radius: 60, maxZoom: 17 });
    clusterIndex.load(features);
    updateClusters();
  }

  function updateClusters() {
    if (!map || mapFailed || !clusterIndex) return;
    clusterMarkers.forEach(function (m) { m.remove(); });
    clusterMarkers = [];
    var b = map.getBounds();
    var clusters = clusterIndex.getClusters(
      [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      Math.floor(map.getZoom())
    );
    clusters.forEach(function (c) {
      var coords = c.geometry.coordinates;
      var props = c.properties;
      var el = document.createElement('div');
      el.className = 'marker-wrap';
      if (props.cluster) {
        var cover = photoById[props.coverId];
        el.innerHTML = '<div class="marker-inner">' +
          (cover ? '<img class="photo-marker cluster-marker" src="' + cover.thumbDataUrl + '" />'
                 : '<div class="photo-marker cluster-marker"></div>') +
          '<span class="count-badge">' + props.point_count_abbreviated + '</span></div>';
        el.addEventListener('click', function () {
          map.easeTo({
            center: coords,
            zoom: clusterIndex.getClusterExpansionZoom(props.cluster_id),
            duration: 400
          });
        });
      } else {
        var list = photosOfPin(props.pinId);
        if (!list.length) return;
        var pin = pinById[props.pinId];
        el.innerHTML = '<div class="marker-inner">' +
          '<img class="photo-marker" src="' + list[0].thumbDataUrl + '" />' +
          (props.count > 1 ? '<span class="count-badge">' + props.count + '</span>' : '') +
          '</div>';
        el.addEventListener('click', function (e) {
          // 同空图钉：阻止冒泡，否则 popup 被 closeOnClick 立刻关掉
          e.stopPropagation();
          openPinPopup(pin, list);
        });
      }
      clusterMarkers.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(coords).addTo(map));
    });
  }

  // ---- 备注标记 ----
  // hex #rrggbb + 不透明度 → rgba() 字符串（文字背景用）
  function hexToRgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function renderNoteMarkers() {
    noteMarkers.forEach(function (m) { m.remove(); });
    noteMarkers = [];
    notes.forEach(function (n) {
      var isText = n.kind === 'text';
      var el = document.createElement('div');
      if (isText) {
        // 文字标注：常显文字；无背景时用白色光晕（与主应用一致）
        el.textContent = n.text || '文字';
        var css = 'color:' + (n.color || '#f59e0b') + ';font-weight:700;white-space:nowrap;cursor:pointer;' +
          'font-size:' + (n.fontSize || 14) + 'px;';
        if (n.fontFamily) css += 'font-family:' + n.fontFamily + ';';
        if (n.bgColor) {
          css += 'background:' + hexToRgba(n.bgColor, n.bgOpacity == null ? 1 : n.bgOpacity) + ';' +
            'padding:2px 6px;border-radius:6px;';
        } else {
          css += 'text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 3px #fff,0 0 3px #fff,0 1px 2px rgba(0,0,0,0.3);';
        }
        el.style.cssText = css;
      } else {
        el.className = 'note-marker';
        el.style.background = n.color || '#f59e0b';
        el.title = n.text;
      }
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        if (popup) popup.remove();
        var d = document.createElement('div');
        d.textContent = n.text;
        popup = new maplibregl.Popup({ closeButton: true, maxWidth: '260px' })
          .setLngLat([n.lng, n.lat])
          .setDOMContent(d)
          .addTo(map);
      });
      noteMarkers.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([n.lng, n.lat]).addTo(map));
    });
  }

  // ---- 路线 / 绘制图形（GeoJSON 图层） + 箭头 ----
  function addVectorLayers() {
    if (!map || mapFailed) return;
    var lineFeatures = [];
    var fillFeatures = [];
    routes.forEach(function (r) {
      if (r.waypoints.length < 2) return;
      lineFeatures.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: r.waypoints },
        properties: { color: r.color || '#3b82f6' }
      });
    });
    drawings.forEach(function (d) {
      if (d.kind === 'polygon' && d.coordinates.length >= 3) {
        fillFeatures.push({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [d.coordinates] },
          properties: { color: d.color || '#3b82f6' }
        });
      } else if (d.kind === 'line' && d.coordinates.length >= 2) {
        lineFeatures.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: d.coordinates },
          properties: { color: d.color || '#3b82f6' }
        });
      }
    });
    var lineData = { type: 'FeatureCollection', features: lineFeatures };
    var fillData = { type: 'FeatureCollection', features: fillFeatures };
    var lineSrc = map.getSource('pinpic-lines');
    if (lineSrc) lineSrc.setData(lineData);
    else {
      map.addSource('pinpic-lines', { type: 'geojson', data: lineData });
      map.addLayer({
        id: 'pinpic-lines', type: 'line', source: 'pinpic-lines',
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.9 }
      });
    }
    var fillSrc = map.getSource('pinpic-fills');
    if (fillSrc) fillSrc.setData(fillData);
    else {
      map.addSource('pinpic-fills', { type: 'geojson', data: fillData });
      map.addLayer({
        id: 'pinpic-fills', type: 'fill', source: 'pinpic-fills',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 }
      });
      map.addLayer({
        id: 'pinpic-fills-outline', type: 'line', source: 'pinpic-fills',
        paint: { 'line-color': ['get', 'color'], 'line-width': 2 }
      });
    }
    renderArrowMarkers();
  }

  function renderArrowMarkers() {
    arrowMarkers.forEach(function (m) { m.remove(); });
    arrowMarkers = [];
    drawings.forEach(function (d) {
      if (d.kind !== 'line' || !d.arrow || d.coordinates.length < 2) return;
      var pts = d.coordinates;
      var a = pts[pts.length - 2];
      var b = pts[pts.length - 1];
      // 正北上方的方位角（顺时针）：三角指北，按方位角旋转。
      // 旋转必须放在内部子元素上：maplibre 会在 marker 根元素上注入定位 transform。
      var angle = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
      var el = document.createElement('div');
      var tri = document.createElement('div');
      tri.style.cssText = 'width:0;height:0;border-left:6px solid transparent;' +
        'border-right:6px solid transparent;border-bottom:12px solid ' + (d.color || '#3b82f6') +
        ';transform:rotate(' + angle + 'deg);';
      el.appendChild(tri);
      arrowMarkers.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(b).addTo(map));
    });
  }

  // ---- 地图初始化与降级 ----
  function dataBounds() {
    var pts = [];
    pins.forEach(function (p) { pts.push([p.lng, p.lat]); });
    notes.forEach(function (n) { pts.push([n.lng, n.lat]); });
    routes.forEach(function (r) { r.waypoints.forEach(function (w) { pts.push(w); }); });
    drawings.forEach(function (d) { d.coordinates.forEach(function (c) { pts.push(c); }); });
    if (!pts.length) return null;
    var bounds = new maplibregl.LngLatBounds(pts[0], pts[0]);
    pts.forEach(function (p) { bounds.extend(p); });
    return bounds;
  }

  function initMap() {
    if (window.__cdnFail || typeof maplibregl === 'undefined' || typeof Supercluster === 'undefined') {
      showFallback('地图资源加载失败（需要网络），已切换为简易视图');
      return;
    }
    try {
      map = new maplibregl.Map({
        container: 'map',
        style: basemapStyle('carto'),
        center: [105, 35],
        zoom: 3
      });
    } catch (e) {
      showFallback('地图初始化失败，已切换为简易视图');
      return;
    }
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.on('load', function () {
      mapReady = true;
      var bounds = dataBounds();
      if (bounds) map.fitBounds(bounds, { padding: 60, maxZoom: 12 });
      addVectorLayers();
      rebuildClusters();
      renderNoteMarkers();
      map.on('moveend', updateClusters);
    });
    var errCount = 0;
    map.on('error', function () {
      if (mapFailed) return;
      errCount += 1;
      // 样式尚未就绪就出错，或持续大量瓦片错误 → 降级
      if (!mapReady || errCount > 5) {
        showFallback('底图瓦片加载失败（需要网络），已切换为简易视图');
      }
    });
  }

  renderAlbumChips();
  renderBasemapChips();
  initThemeToggle();
  initSidebarToggle();
  renderSidebar();
  initMap();
})();
</script>
</body>
</html>
`;
}
