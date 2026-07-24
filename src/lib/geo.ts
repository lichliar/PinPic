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
