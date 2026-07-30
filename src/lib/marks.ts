import { db } from "@/lib/db";
import { DEFAULT_MARK_COLOR } from "@/lib/mark-colors";
import { requestRoute } from "@/lib/routing";
import { useAppStore } from "@/store/app-store";

/** 各工具所需的最少点数；note 是单击创建，不在此列 */
export const MIN_POINTS: Record<"route" | "drawLine" | "drawPolygon", number> = {
  route: 2,
  drawLine: 2,
  drawPolygon: 3,
};

/** 在指定位置创建自由标记点，并打开编辑弹窗；kind="text" 时创建纯文字标注 */
export async function createNoteAt(
  lng: number,
  lat: number,
  kind: "pin" | "text" = "pin",
): Promise<void> {
  const id = crypto.randomUUID();
  await db.notes.add({
    id,
    lng,
    lat,
    text: "",
    color: DEFAULT_MARK_COLOR,
    // pin 是缺省形态，不写字段，保持旧数据形态
    ...(kind === "text" ? { kind } : {}),
    createdAt: Date.now(),
  });
  const s = useAppStore.getState();
  s.setActiveTool(null);
  s.setEditingNoteId(id);
}

/**
 * 结束当前的路线/绘制取点并保存。
 * 点数不足时返回 false（调用方据此提示），成功后清空工具状态。
 */
export async function finishDraft(): Promise<boolean> {
  const s = useAppStore.getState();
  const tool = s.activeTool;
  if (!tool || tool === "note" || tool === "text") return false;
  // 双击结束会先触发两次 click 取点，去掉末尾的重复点
  const raw = s.draftCoords;
  const points = raw.filter(
    (p, i) =>
      i === 0 ||
      Math.abs(p[0] - raw[i - 1][0]) > 1e-9 ||
      Math.abs(p[1] - raw[i - 1][1]) > 1e-9,
  );
  if (points.length < MIN_POINTS[tool]) return false;

  if (tool === "route") {
    const mode = s.routeMode;
    // 路网规划模式：请求 /api/route 贴合路网；失败静默退回直线，不阻断保存
    const plan =
      mode !== "straight" ? await requestRoute(points, mode) : null;
    const count = await db.routes.count();
    await db.routes.add({
      id: crypto.randomUUID(),
      name: `路线 ${count + 1}`,
      color: DEFAULT_MARK_COLOR,
      waypoints: points,
      ...(plan && mode !== "straight" ? { path: plan.path, mode } : {}),
      createdAt: Date.now(),
    });
  } else {
    const isPolygon = tool === "drawPolygon";
    // 多边形闭合：首尾同点
    const coordinates =
      isPolygon &&
      (points[0][0] !== points[points.length - 1][0] ||
        points[0][1] !== points[points.length - 1][1])
        ? [...points, points[0]]
        : points;
    const count = await db.drawings.count();
    await db.drawings.add({
      id: crypto.randomUUID(),
      kind: isPolygon ? "polygon" : "line",
      coordinates,
      color: DEFAULT_MARK_COLOR,
      name: `${isPolygon ? "区域" : "线条"} ${count + 1}`,
      createdAt: Date.now(),
    });
  }
  s.setActiveTool(null);
  return true;
}
