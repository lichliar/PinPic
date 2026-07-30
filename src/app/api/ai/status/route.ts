import { NextResponse } from "next/server";
import { detectClis } from "@/lib/server/ai-cli";
import type { AiStatusResponse } from "@/lib/ai-protocol";

export const runtime = "nodejs";

export async function GET() {
  const clis = await detectClis();
  return NextResponse.json<AiStatusResponse>({ clis });
}
