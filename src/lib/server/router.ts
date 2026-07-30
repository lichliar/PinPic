const USER_AGENT = "pinpic/0.1 (https://localhost; personal tool)";
/** 串行限速：每秒最多 1 次请求（OSRM demo 服务条款要求），留 100ms 余量 */
const MIN_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 15_000;
/** demo 服务单次请求的坐标数上限取保守值 */
export const MAX_ROUTE_POINTS = 50;

export type RouteProfile = "driving" | "walking" | "cycling";

export const ROUTE_PROFILES: RouteProfile[] = ["driving", "walking", "cycling"];

export interface RouteResult {
  /** 贴合路网的完整折线坐标（[lng, lat] 有序点列） */
  path: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

interface OsrmResponse {
  code?: string;
  routes?: {
    geometry?: { coordinates?: [number, number][] };
    distance?: number;
    duration?: number;
  }[];
}

let queue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;
const cache = new Map<string, RouteResult>();

function cacheKey(points: [number, number][], profile: RouteProfile): string {
  const r = (n: number) => n.toFixed(5);
  return `${profile}|${points.map(([lng, lat]) => `${r(lng)},${r(lat)}`).join(";")}`;
}

async function fetchOsrm(
  points: [number, number][],
  profile: RouteProfile,
): Promise<RouteResult> {
  const coords = points.map(([lng, lat]) => `${lng},${lat}`).join(";");
  const url = new URL(
    `https://router.project-osrm.org/route/v1/${profile}/${coords}`,
  );
  url.searchParams.set("overview", "full");
  url.searchParams.set("geometries", "geojson");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as OsrmResponse;
    // NoRoute：两点间路网不可达（如跨海），与网络故障同样视为失败
    if (data.code !== "Ok") throw new Error(`OSRM ${data.code ?? "未知响应"}`);
    const route = data.routes?.[0];
    const coords2 = route?.geometry?.coordinates;
    if (!coords2 || coords2.length < 2) throw new Error("OSRM 未返回路径");
    return {
      path: coords2,
      distanceMeters: route?.distance ?? 0,
      durationSeconds: route?.duration ?? 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 路线规划（OSRM demo server，支持 driving/walking/cycling）。
 * 串行限速 + 模块级缓存；任何失败都抛错，由调用方决定兜底。
 */
export function planRoute(
  points: [number, number][],
  profile: RouteProfile,
): Promise<RouteResult> {
  const key = cacheKey(points, profile);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  // 模块级 promise 链串行化所有请求，保证间隔 ≥ MIN_INTERVAL_MS
  const task = queue.then(async () => {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
    const result = await fetchOsrm(points, profile);
    cache.set(key, result);
    return result;
  });
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}
