import { NextRequest, NextResponse } from "next/server";
import { geocode } from "@/lib/server/geocoder";
import type { AiViewBox, GeocodeResult } from "@/lib/ai-protocol";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json({ error: "缺少查询参数 q" }, { status: 400 });
  }
  let viewbox: AiViewBox | undefined;
  const viewboxParam = req.nextUrl.searchParams.get("viewbox");
  if (viewboxParam) {
    const parts = viewboxParam.split(",").map(Number);
    if (parts.length !== 4 || !parts.every(Number.isFinite)) {
      return NextResponse.json(
        { error: "viewbox 格式应为 minLng,minLat,maxLng,maxLat" },
        { status: 400 },
      );
    }
    const [minLng, minLat, maxLng, maxLat] = parts;
    viewbox = { minLng, minLat, maxLng, maxLat };
  }
  try {
    const results = await geocode(q, viewbox);
    return NextResponse.json<{ results: GeocodeResult[] }>({ results });
  } catch (err) {
    return NextResponse.json(
      { error: `geocode 失败：${err instanceof Error ? err.message : String(err)}` },
      { status: 502 },
    );
  }
}
