import { db, type RouteMode } from "@/lib/db";

export interface RoutePlan {
  path: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

/**
 * 请求 /api/route 做路网规划；任何失败（网络/无路径/超点）都返回 null，
 * 调用方按直线兜底，不阻断保存流程。
 */
export async function requestRoute(
  points: [number, number][],
  mode: RouteMode,
): Promise<RoutePlan | null> {
  try {
    const qs = new URLSearchParams({
      profile: mode,
      points: points.map(([lng, lat]) => `${lng},${lat}`).join(";"),
    });
    const res = await fetch(`/api/route?${qs}`);
    if (!res.ok) return null;
    return (await res.json()) as RoutePlan;
  } catch {
    return null;
  }
}

/**
 * 端点拖动后按原有出行方式重新规划；
 * 规划失败则清掉 path/mode，路线退回直线形态。
 */
export async function rerouteStoredRoute(routeId: string): Promise<void> {
  const route = await db.routes.get(routeId);
  if (!route?.mode) return;
  const plan = await requestRoute(route.waypoints, route.mode);
  if (plan) {
    await db.routes.update(routeId, { path: plan.path });
  } else {
    await db.routes
      .where("id")
      .equals(routeId)
      .modify((r) => {
        delete r.path;
        delete r.mode;
      });
  }
}
