/**
 * 未保存更改（脏）标记：当前工作区自上次保存（导出 ZIP）以来是否有数据修改。
 * 存 sessionStorage：会话内 F5 保持，关闭标签页即失效（与"会话"语义一致）。
 */

const DIRTY_KEY = "pinpic-dirty";

export function markDirty(): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(DIRTY_KEY, "1");
}

export function isDirty(): boolean {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(DIRTY_KEY) === "1";
}

export function clearDirty(): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(DIRTY_KEY);
}
