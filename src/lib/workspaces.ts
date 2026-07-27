import Dexie from "dexie";

/**
 * 多工作区（多数据集）：每个工作区一个独立的 Dexie 数据库。
 * 注册表和当前工作区 id 存 localStorage；切换工作区 = 写当前 id + 整页 reload，
 * db 单例在模块初始化时按当前工作区决定数据库名（见 lib/db.ts）。
 */

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
}

const REGISTRY_KEY = "pinpic-workspaces";
const CURRENT_KEY = "pinpic-current-ws";

/** 默认工作区沿用历史数据库名 "pinpic"，老用户数据无缝保留 */
export const DEFAULT_WORKSPACE: Workspace = {
  id: "default",
  name: "默认空间",
  createdAt: 0,
};

export function dbNameFor(id: string): string {
  return id === DEFAULT_WORKSPACE.id ? "pinpic" : `pinpic-ws-${id}`;
}

export function listWorkspaces(): Workspace[] {
  try {
    const raw = localStorage.getItem(REGISTRY_KEY);
    if (raw) {
      const list = JSON.parse(raw) as Workspace[];
      if (Array.isArray(list) && list.length > 0) return list;
    }
  } catch {
    // 注册表损坏时回退默认空间
  }
  const init = [DEFAULT_WORKSPACE];
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(init));
  return init;
}

function saveRegistry(list: Workspace[]): void {
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(list));
}

export function getCurrentWorkspace(): Workspace {
  const list = listWorkspaces();
  const id = localStorage.getItem(CURRENT_KEY);
  return list.find((w) => w.id === id) ?? list[0];
}

/** db.ts 启动时用；防御 SSR/构建期求值（无 window 时回退默认库名） */
export function currentDbName(): string {
  if (typeof window === "undefined") return dbNameFor(DEFAULT_WORKSPACE.id);
  return dbNameFor(getCurrentWorkspace().id);
}

export function createWorkspace(name: string): Workspace {
  const ws: Workspace = {
    id: crypto.randomUUID(),
    name,
    createdAt: Date.now(),
  };
  saveRegistry([...listWorkspaces(), ws]);
  return ws;
}

export function renameWorkspace(id: string, name: string): void {
  saveRegistry(listWorkspaces().map((w) => (w.id === id ? { ...w, name } : w)));
}

/** 切换工作区：写当前 id 后整页 reload，所有查询/地图状态随之重置 */
export function switchWorkspace(id: string): void {
  if (id === getCurrentWorkspace().id) return;
  localStorage.setItem(CURRENT_KEY, id);
  location.reload();
}

/** 删除当前工作区时登记的待删数据库名（当前库有打开的连接，直接 Dexie.delete 会挂起，须先切走再删） */
const PENDING_DELETE_KEY = "pinpic-pending-delete-dbs";

/** 启动时清理待删除的工作区数据库；db.ts 在打开当前库之前调用 */
export function processPendingDeletes(): void {
  if (typeof window === "undefined") return;
  let names: string[] = [];
  try {
    names = JSON.parse(localStorage.getItem(PENDING_DELETE_KEY) ?? "[]");
  } catch {
    // 标记损坏时直接丢弃
  }
  if (!names.length) return;
  localStorage.removeItem(PENDING_DELETE_KEY);
  const current = currentDbName();
  for (const name of names) {
    if (name === current) continue;
    Dexie.delete(name).catch(() => {});
  }
}

/**
 * 删除工作区及其数据库；默认空间不可删除。
 * 删除当前工作区 = 登记待删 + 切回默认空间（reload 后由 processPendingDeletes 清库）
 */
export async function deleteWorkspace(id: string): Promise<void> {
  if (id === DEFAULT_WORKSPACE.id) {
    throw new Error("默认空间不可删除");
  }
  saveRegistry(listWorkspaces().filter((w) => w.id !== id));
  if (id === getCurrentWorkspace().id) {
    localStorage.setItem(PENDING_DELETE_KEY, JSON.stringify([dbNameFor(id)]));
    switchWorkspace(DEFAULT_WORKSPACE.id);
    return;
  }
  await Dexie.delete(dbNameFor(id));
}
