import { NextRequest, NextResponse } from "next/server";
import {
  MAX_ROUTE_POINTS,
  planRoute,
  ROUTE_PROFILES,
  type RouteProfile,
  type RouteResult,
} from "@/lib/server/router";

export const runtime = "nodejs";

/** GET /api/route?profile=driving&points=lng,lat;lng,lat… → 贴合路网的路径 */
export async function GET(req: NextRequest) {
  const profileParam = req.nextUrl.searchParams.get("profile");
  if (!ROUTE_PROFILES.includes(profileParam as RouteProfile)) {
    return NextResponse.json(
      { error: `profile 应为 ${ROUTE_PROFILES.join("/")}` },
      { status: 400 },
    );
  }
  const profile = profileParam as RouteProfile;

  const pointsParam = req.nextUrl.searchParams.get("points") ?? "";
  const points: [number, number][] = pointsParam
    .split(";")
    .filter(Boolean)
    .map((pair) => pair.split(",").map(Number) as [number, number]);
  if (
    points.length < 2 ||
    points.length > MAX_ROUTE_POINTS ||
    points.some(([lng, lat]) => !Number.isFinite(lng) || !Number.isFinite(lat))
  ) {
    return NextResponse.json(
      { error: `points 应为 2–${MAX_ROUTE_POINTS} 个 "lng,lat"，分号分隔` },
      { status: 400 },
    );
  }

  try {
    const result = await planRoute(points, profile);
    return NextResponse.json<RouteResult>(result);
  } catch (err) {
    return NextResponse.json(
      { error: `route 失败：${err instanceof Error ? err.message : String(err)}` },
      { status: 502 },
    );
  }
}
