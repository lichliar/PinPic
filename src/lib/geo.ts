import type { Pin } from "@/lib/db";

/** 两点间球面距离（米） */
export function haversineMeters(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 折线总长（米） */
export function pathLengthMeters(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMeters(
      coords[i - 1][0],
      coords[i - 1][1],
      coords[i][0],
      coords[i][1],
    );
  }
  return total;
}

/** 球面多边形面积（平方米），环首尾是否闭合均可 */
export function polygonAreaSquareMeters(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lng1, lat1] = ring[i];
    const [lng2, lat2] = ring[(i + 1) % ring.length];
    sum += toRad(lng2 - lng1) * (Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((sum * R * R) / 2);
}

/** 长度标签文案："523 米" / "1.24 公里" */
export function formatLength(m: number): string {
  return m < 1000
    ? `${Math.round(m)} 米`
    : `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} 公里`;
}

/** 面积标签文案："850 ㎡" / "1.25 k㎡" */
export function formatArea(m2: number): string {
  return m2 < 1_000_000
    ? `${Math.round(m2)} ㎡`
    : `${(m2 / 1_000_000).toFixed(2)} k㎡`;
}

/** 折线的长度中点（标注落位用，段内线性插值）；少于 2 点返回首点 */
export function pathMidpoint(coords: [number, number][]): [number, number] {
  if (coords.length < 2) return coords[0];
  const half = pathLengthMeters(coords) / 2;
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    const seg = haversineMeters(
      coords[i - 1][0],
      coords[i - 1][1],
      coords[i][0],
      coords[i][1],
    );
    if (acc + seg >= half && seg > 0) {
      const t = (half - acc) / seg;
      return [
        coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t,
        coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t,
      ];
    }
    acc += seg;
  }
  return coords[coords.length - 1];
}

/** 多边形标注落位：顶点平均（闭合环去掉重复末点） */
export function ringCentroid(ring: [number, number][]): [number, number] {
  const closed =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring;
  let lng = 0;
  let lat = 0;
  for (const p of pts) {
    lng += p[0];
    lat += p[1];
  }
  return [lng / pts.length, lat / pts.length];
}

/** 自动落点吸附半径：30 米，吸收 GPS 抖动又不至于合并相邻景点 */
export const PIN_SNAP_THRESHOLD_M = 30;

/** 在已有图钉中找距离 (lng,lat) 最近且在阈值内的那个 */
export function findNearbyPin(
  pins: Pin[],
  lng: number,
  lat: number,
  thresholdM: number = PIN_SNAP_THRESHOLD_M,
): Pin | null {
  let best: Pin | null = null;
  let bestDist = Infinity;
  for (const pin of pins) {
    const d = haversineMeters(pin.lng, pin.lat, lng, lat);
    if (d <= thresholdM && d < bestDist) {
      best = pin;
      bestDist = d;
    }
  }
  return best;
}
