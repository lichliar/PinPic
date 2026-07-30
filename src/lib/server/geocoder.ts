import type { AiViewBox, GeocodeResult } from "@/lib/ai-protocol";

const USER_AGENT = "pinpic/0.1 (https://localhost; personal tool)";
/** 串行限速：每秒最多 1 次请求（Nominatim 使用政策要求），留 100ms 余量 */
const MIN_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 12_000;

type Provider = "photon" | "nominatim";

/**
 * 默认用 Photon（komoot，基于 OSM 数据）——nominatim.openstreetmap.org
 * 在国内网络不可达。可用环境变量 PINPIC_GEOCODE_PROVIDER=nominatim 强制切换。
 */
const PRIMARY: Provider =
  process.env.PINPIC_GEOCODE_PROVIDER === "nominatim" ? "nominatim" : "photon";
const FALLBACK: Provider = PRIMARY === "photon" ? "nominatim" : "photon";

let queue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;
const cache = new Map<string, GeocodeResult[]>();

function cacheKey(query: string, viewbox?: AiViewBox): string {
  if (!viewbox) return query;
  const r = (n: number) => n.toFixed(2);
  return `${query}|${r(viewbox.minLng)},${r(viewbox.minLat)},${r(viewbox.maxLng)},${r(viewbox.maxLat)}`;
}

async function fetchJson(url: URL): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---- Photon（https://photon.komoot.io） ----

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
    type?: string;
  };
}

async function geocodePhoton(
  query: string,
  viewbox?: AiViewBox,
): Promise<GeocodeResult[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "5");
  // Photon 仅支持 default/de/en/fr；default 返回当地语言名称（国内 POI 即中文）
  url.searchParams.set("lang", "default");
  if (viewbox) {
    // Photon bbox 顺序为 minLng,minLat,maxLng,maxLat
    url.searchParams.set(
      "bbox",
      `${viewbox.minLng},${viewbox.minLat},${viewbox.maxLng},${viewbox.maxLat}`,
    );
  }
  const data = (await fetchJson(url)) as { features?: PhotonFeature[] };
  return (Array.isArray(data.features) ? data.features : [])
    .map((f): GeocodeResult | null => {
      const coords = f.geometry?.coordinates;
      if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1]))
        return null;
      const p = f.properties ?? {};
      const parts = [p.name, p.district, p.city, p.state, p.country].filter(
        (s): s is string => !!s,
      );
      return {
        displayName: parts.length > 0 ? parts.join(", ") : query,
        lng: coords[0],
        lat: coords[1],
        type: p.type,
      };
    })
    .filter((r): r is GeocodeResult => r !== null);
}

// ---- Nominatim（https://nominatim.openstreetmap.org） ----

interface NominatimItem {
  display_name?: string;
  lon?: string;
  lat?: string;
  type?: string;
  importance?: number;
}

async function geocodeNominatim(
  query: string,
  viewbox?: AiViewBox,
): Promise<GeocodeResult[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "5");
  url.searchParams.set("accept-language", "zh");
  url.searchParams.set("q", query);
  if (viewbox) {
    // Nominatim viewbox 顺序为 左上(minLng,maxLat) 到 右下(maxLng,minLat)
    url.searchParams.set(
      "viewbox",
      `${viewbox.minLng},${viewbox.maxLat},${viewbox.maxLng},${viewbox.minLat}`,
    );
  }
  const data = (await fetchJson(url)) as NominatimItem[];
  return (Array.isArray(data) ? data : [])
    .filter((item) => item.lon != null && item.lat != null)
    .map((item) => ({
      displayName: item.display_name ?? query,
      lng: Number(item.lon),
      lat: Number(item.lat),
      type: item.type,
      importance: item.importance,
    }))
    .filter((r) => Number.isFinite(r.lng) && Number.isFinite(r.lat));
}

async function fetchGeocode(
  query: string,
  viewbox?: AiViewBox,
): Promise<GeocodeResult[]> {
  const primary = PRIMARY === "photon" ? geocodePhoton : geocodeNominatim;
  const fallback = PRIMARY === "photon" ? geocodeNominatim : geocodePhoton;
  try {
    return await primary(query, viewbox);
  } catch (err) {
    // 主 provider 网络不可达时回退备用 provider 一次
    console.warn(
      `[geocode] ${PRIMARY} 失败，回退 ${FALLBACK}：`,
      err instanceof Error ? err.message : err,
    );
    return fallback(query, viewbox);
  }
}

/** 地理编码：串行限速 + 模块级缓存；两个 provider 都失败抛错，查询无结果返回空数组 */
export function geocode(
  query: string,
  viewbox?: AiViewBox,
): Promise<GeocodeResult[]> {
  const key = cacheKey(query, viewbox);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  // 模块级 promise 链串行化所有请求，保证间隔 ≥ MIN_INTERVAL_MS
  const task = queue.then(async () => {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
    const results = await fetchGeocode(query, viewbox);
    cache.set(key, results);
    return results;
  });
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}
