import type {
  AiAction,
  AiChatRequest,
  AiChatResponse,
  AiStatusResponse,
} from "@/lib/ai-protocol";
import { db } from "@/lib/db";
import { createManualPin } from "@/lib/pins";
import { DEFAULT_MARK_COLOR } from "@/lib/mark-colors";
import { useAppStore } from "@/store/app-store";

/** AI 标注固定用玫红色，与手动标注（默认蓝）区分，便于溯源 */
export const AI_NOTE_COLOR = "#e11d48";

/** 注入请求的已有标注摘要上限 */
const CONTEXT_EXISTING_LIMIT = 50;

/**
 * 按序执行 AI 返回的地图动作。单个动作失败不中断后续，记入 failed。
 * 返回成功数与失败描述列表。
 */
export async function executeAiActions(
  actions: AiAction[],
): Promise<{ done: number; failed: string[] }> {
  let done = 0;
  const failed: string[] = [];
  for (const action of actions) {
    try {
      await executeOne(action);
      done++;
    } catch (e) {
      failed.push(
        `${describeAction(action)}：${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  return { done, failed };
}

async function executeOne(action: AiAction): Promise<void> {
  switch (action.action) {
    case "flyTo":
      useAppStore.getState().requestFlyTo([action.lng, action.lat], action.zoom);
      return;
    case "addNote": {
      // 直接写库而不是走 createNoteAt：后者会弹出编辑弹窗，不适合批量 AI 标注
      const kind = action.kind ?? "pin";
      await db.notes.add({
        id: crypto.randomUUID(),
        lng: action.lng,
        lat: action.lat,
        text: action.text,
        color: action.color ?? AI_NOTE_COLOR,
        // 与 createNoteAt 保持一致：pin 是缺省形态，不写字段
        ...(kind === "text" ? { kind } : {}),
        createdAt: Date.now(),
      });
      return;
    }
    case "addPin": {
      const pin = await createManualPin(action.lng, action.lat);
      if (action.name || action.note) {
        await db.pins.update(pin.id, {
          ...(action.name ? { name: action.name } : {}),
          ...(action.note ? { note: action.note } : {}),
        });
      }
      return;
    }
    case "addRoute":
      await db.routes.add({
        id: crypto.randomUUID(),
        name: action.name,
        color: action.color ?? DEFAULT_MARK_COLOR,
        waypoints: action.waypoints,
        createdAt: Date.now(),
      });
      return;
  }
}

function describeAction(action: AiAction): string {
  switch (action.action) {
    case "flyTo":
      return "地图飞行";
    case "addNote":
      return `标注「${action.text.slice(0, 20)}」`;
    case "addPin":
      return `图钉「${action.name ?? `${action.lng},${action.lat}`}」`;
    case "addRoute":
      return `路线「${action.name}」`;
  }
}

/** 组装注入请求的已有图钉/笔记摘要（name/lng/lat，上限 CONTEXT_EXISTING_LIMIT 条） */
export async function buildAiContextExisting(): Promise<
  { name?: string; lng: number; lat: number }[]
> {
  const [pins, notes] = await Promise.all([db.pins.toArray(), db.notes.toArray()]);
  const existing = [
    ...pins.map((p) => ({ name: p.name, lng: p.lng, lat: p.lat })),
    ...notes.map((n) => ({
      name: n.text ? n.text.slice(0, 30) : undefined,
      lng: n.lng,
      lat: n.lat,
    })),
  ];
  return existing.slice(0, CONTEXT_EXISTING_LIMIT);
}

/** 查询可用的 AI CLI 列表；请求失败时抛错，由调用方决定提示 */
export async function fetchAiStatus(): Promise<AiStatusResponse> {
  const res = await fetch("/api/ai/status");
  if (!res.ok) throw new Error(`状态查询失败（HTTP ${res.status}）`);
  return (await res.json()) as AiStatusResponse;
}

/**
 * 发送 AI 聊天请求。一次请求可能耗时 1–3 分钟（CLI 调用 + geocode 限速），
 * 因此不设超时，交给 fetch 默认行为。
 */
export async function sendAiChat(req: AiChatRequest): Promise<AiChatResponse> {
  const res = await fetch("/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`请求失败（HTTP ${res.status}）`);
  return (await res.json()) as AiChatResponse;
}
