import { NextResponse } from "next/server";
import { pickCli, runCliPrompt } from "@/lib/server/ai-cli";
import { geocode } from "@/lib/server/geocoder";
import type {
  AiAction,
  AiChatRequest,
  AiChatResponse,
  AiPlaceCandidate,
} from "@/lib/ai-protocol";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_PLACES = 8;
const CLI_TIMEOUT_MS = 180_000;
/** 路由总时长预算，尽量控制在 4 分钟内 */
const ROUTE_BUDGET_MS = 240_000;

interface ParsedReply {
  answer: string;
  places: AiPlaceCandidate[];
}

/** 从 stdout 提取 JSON 文本：优先 ```json 围栏，其次首个 { 到末个 } */
function extractJsonText(raw: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  if (fenced && fenced[1].includes("{")) return fenced[1].trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  return raw.slice(start, end + 1);
}

/** JSON.parse + 手工字段校验，places 截断到 MAX_PLACES */
function parseReply(raw: string): ParsedReply | null {
  const text = extractJsonText(raw);
  if (!text) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const obj = data as Record<string, unknown>;
  const places: AiPlaceCandidate[] = [];
  if (Array.isArray(obj.places)) {
    for (const p of obj.places) {
      if (typeof p !== "object" || p === null) continue;
      const rec = p as Record<string, unknown>;
      if (typeof rec.name !== "string" || typeof rec.searchQuery !== "string") continue;
      if (!rec.name.trim() || !rec.searchQuery.trim()) continue;
      places.push({
        name: rec.name,
        searchQuery: rec.searchQuery,
        description: typeof rec.description === "string" ? rec.description : "",
      });
      if (places.length >= MAX_PLACES) break;
    }
  }
  return { answer: typeof obj.answer === "string" ? obj.answer : "", places };
}

function buildFirstPrompt(body: AiChatRequest): string {
  const lines: string[] = [
    "用户正在一个地图照片标注应用（Pinpic）中提问。请回答用户的问题，并在适合时推荐相关地点。",
    "",
    "【输出要求】",
    "只输出一个 JSON 代码块（```json 围栏），不要输出任何其他内容。格式：",
    '{"answer": "给用户的完整文字回答（中文，可含 markdown，地点的详细介绍写在这里）", "places": [{"name": "地点名", "searchQuery": "用于地理编码的查询词，含城市名，如 深圳 世界之窗", "description": "该地点的一句话简介，会作为图钉备注展示，50-80字"}]}',
    `- places 最多 ${MAX_PLACES} 个；searchQuery 务必包含城市等限定信息，越具体越好。`,
    "- 推荐的地点会以图钉形式标注到地图上：name 作为图钉标题，description 作为图钉备注，用户点击图钉即可看到，因此 description 要精炼、言之有物。",
    "- 绝对不要自己编造经纬度坐标，坐标由系统另行查询。",
    "- 若用户的问题只是闲聊、明显不需要在地图上标注地点，places 输出空数组即可。",
  ];
  const existing = body.context?.existing ?? [];
  const existingNames = existing.map((e) => e.name).filter(Boolean) as string[];
  if (existingNames.length > 0) {
    lines.push(
      "",
      `【已有标注】地图上已存在以下地点，请避免重复推荐：${existingNames.join("、")}`,
    );
  }
  lines.push("", `【用户问题】${body.question}`);
  return lines.join("\n");
}

function buildFixPrompt(failures: AiPlaceCandidate[], question: string): string {
  const list = failures
    .map((f) => `- ${f.name}（原查询词：${f.searchQuery}）`)
    .join("\n");
  return [
    "之前推荐的以下地点在 OpenStreetMap 地理编码中查不到坐标：",
    list,
    "",
    "请为每个地点给出更规范的地理编码查询词（含国家/省/城市，尽量使用官方名称）。",
    "只输出一个 JSON 代码块，格式：",
    '{"fixes": [{"name": "与原列表一致的地点名", "searchQuery": "修正后的查询词"}]}',
    "",
    `（背景：用户最初的问题是「${question}」）`,
  ].join("\n");
}

/** 解析第 2 轮的查询词修正结果：name -> searchQuery */
function parseFixes(raw: string): Map<string, string> {
  const map = new Map<string, string>();
  const text = extractJsonText(raw);
  if (!text) return map;
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    if (Array.isArray(data.fixes)) {
      for (const f of data.fixes) {
        if (typeof f !== "object" || f === null) continue;
        const rec = f as Record<string, unknown>;
        if (
          typeof rec.name === "string" &&
          typeof rec.searchQuery === "string" &&
          rec.searchQuery.trim()
        ) {
          map.set(rec.name, rec.searchQuery);
        }
      }
    }
  } catch {
    /* 解析失败则维持原查询词 */
  }
  return map;
}

function jsonError(
  error: string,
  status = 200,
  cliUsed?: string,
): NextResponse {
  const body: AiChatResponse = { ok: false, answer: "", actions: [], error, cliUsed };
  return NextResponse.json<AiChatResponse>(body, { status });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  let body: AiChatRequest;
  try {
    body = (await req.json()) as AiChatRequest;
  } catch {
    return jsonError("请求体不是合法 JSON", 400);
  }
  if (typeof body.question !== "string" || !body.question.trim()) {
    return jsonError("缺少 question 字段", 400);
  }

  const cli = await pickCli(body.cli);
  if (!cli) {
    return jsonError("未检测到可用的 AI CLI（kimi / claude）");
  }

  let raw: string;
  try {
    raw = await runCliPrompt(cli.id, buildFirstPrompt(body), CLI_TIMEOUT_MS);
  } catch (err) {
    return jsonError(
      `AI CLI 调用失败：${err instanceof Error ? err.message : String(err)}`,
      200,
      cli.id,
    );
  }

  // 解析失败则降级为纯聊天：原始输出截断后作为 answer，不产生地图动作
  const parsed = parseReply(raw);
  if (!parsed) {
    return NextResponse.json<AiChatResponse>({
      ok: true,
      answer: raw.slice(0, 2000),
      actions: [],
      cliUsed: cli.id,
    });
  }

  // 逐个 geocode；坐标一律来自 Nominatim，绝不信模型输出
  const view = body.context?.view;
  const resolved: { place: AiPlaceCandidate; lng: number; lat: number }[] = [];
  let failed: AiPlaceCandidate[] = [];
  const tryGeocode = async (place: AiPlaceCandidate, query: string) => {
    const results = await geocode(query, view);
    if (results.length > 0) {
      resolved.push({ place, lng: results[0].lng, lat: results[0].lat });
      return true;
    }
    return false;
  };
  for (const place of parsed.places) {
    try {
      if (!(await tryGeocode(place, place.searchQuery))) failed.push(place);
    } catch {
      failed.push(place);
    }
  }

  // 全部失败时让 CLI 修正查询词，再试一轮（仅一次，受路由总时长预算约束）
  if (failed.length > 0 && resolved.length === 0) {
    const remaining = ROUTE_BUDGET_MS - (Date.now() - startedAt);
    if (remaining > 30_000) {
      try {
        const fixRaw = await runCliPrompt(
          cli.id,
          buildFixPrompt(failed, body.question),
          Math.min(CLI_TIMEOUT_MS, remaining),
        );
        const fixes = parseFixes(fixRaw);
        const stillFailed: AiPlaceCandidate[] = [];
        for (const place of failed) {
          const query = fixes.get(place.name) ?? place.searchQuery;
          try {
            if (!(await tryGeocode(place, query))) stillFailed.push(place);
          } catch {
            stillFailed.push(place);
          }
        }
        failed = stillFailed;
      } catch {
        /* 修正轮失败则维持原失败列表 */
      }
    }
  }

  // 组装动作：先飞到所有点质心，再逐点加图钉（标题=name，备注=简介，popup 直接展示）
  const actions: AiAction[] = [];
  if (resolved.length > 0) {
    const cLng = resolved.reduce((s, r) => s + r.lng, 0) / resolved.length;
    const cLat = resolved.reduce((s, r) => s + r.lat, 0) / resolved.length;
    actions.push({ action: "flyTo", lng: cLng, lat: cLat, zoom: 11 });
    for (const r of resolved) {
      actions.push({
        action: "addPin",
        lng: r.lng,
        lat: r.lat,
        name: r.place.name,
        note: r.place.description,
      });
    }
  }

  return NextResponse.json<AiChatResponse>({
    ok: true,
    answer: parsed.answer,
    actions,
    geocodeFailures: failed.map((f) => f.name),
    cliUsed: cli.id,
  });
}
