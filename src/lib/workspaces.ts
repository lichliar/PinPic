import Dexie from "dexie";
import { clearDirty } from "@/lib/dirty";

/**
 * 工作区 = 一个 ZIP 备份的工作副本：每个工作区一个独立的 Dexie 数据库，
 * 名字即 ZIP 文件名（打开备份时确立）。注册表和当前工作区 id 存 localStorage；
 * 切换工作区 = 写当前 id + 整页 reload，db 单例在模块初始化时按当前工作区决定数据库名（见 lib/db.ts）。
 * CAD 式开始页：无当前工作区 id 即启动页模式（见 resolveEntryMode/enterLauncher），
 * 全新会话一律从开始页进入，会话内 F5 靠 sessionStorage 标记保持当前工作区。
 */

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
}

const REGISTRY_KEY = "pinpic-workspaces";
const CURRENT_KEY = "pinpic-current-ws";
/** sessionStorage 标记：本会话已打开某工作区。用于区分"会话内 F5"与"全新进入"（后者回到开始页） */
const SESSION_KEY = "pinpic-session-open";

/** 旧版"默认空间"的 id：沿用历史数据库名 "pinpic"，老用户数据无缝保留 */
const LEGACY_WORKSPACE_ID = "default";

/** 注册表为空时的兜底（正常流程不会走到：应用模式必然有当前工作区） */
const FALLBACK_WORKSPACE: Workspace = {
  id: LEGACY_WORKSPACE_ID,
  name: "未命名工作区",
  createdAt: 0,
};

export function dbNameFor(id: string): string {
  return id === LEGACY_WORKSPACE_ID ? "pinpic" : `pinpic-ws-${id}`;
}

export function listWorkspaces(): Workspace[] {
  try {
    const raw = localStorage.getItem(REGISTRY_KEY);
    if (raw) {
      const list = JSON.parse(raw) as Workspace[];
      if (Array.isArray(list)) return list;
    }
  } catch {
    // 注册表损坏时按空处理
  }
  return [];
}

/**
 * 旧版迁移：多工作区之前的版本只有一个名为 "pinpic" 的数据库、没有注册表。
 * 若检测到该库存在，补登记为普通工作区（id 沿用 "default"，dbNameFor 映射回旧库名）。
 */
export async function migrateLegacyIfNeeded(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (localStorage.getItem(REGISTRY_KEY)) return false;
  if (!(await Dexie.exists(dbNameFor(LEGACY_WORKSPACE_ID)))) return false;
  saveRegistry([FALLBACK_WORKSPACE]);
  return true;
}

function saveRegistry(list: Workspace[]): void {
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(list));
}

export function getCurrentWorkspace(): Workspace {
  const list = listWorkspaces();
  const id = localStorage.getItem(CURRENT_KEY);
  return list.find((w) => w.id === id) ?? list[0] ?? FALLBACK_WORKSPACE;
}

/** db.ts 启动时用；防御 SSR/构建期求值（无 window 时回退旧库名） */
export function currentDbName(): string {
  if (typeof window === "undefined") return dbNameFor(LEGACY_WORKSPACE_ID);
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

/** 启动页模式：localStorage 没有当前工作区 id 即视为未打开任何"文件"（SSR 时恒 false） */
export function isLauncherMode(): boolean {
  if (typeof window === "undefined") return false;
  return !localStorage.getItem(CURRENT_KEY);
}

/**
 * 客户端启动时调用一次，决定渲染开始页还是应用主界面。
 * 全新会话（sessionStorage 无标记）一律回到开始页；会话内 F5 保持当前工作区。
 */
export function resolveEntryMode(): "launcher" | "app" {
  if (typeof window === "undefined") return "app";
  if (!sessionStorage.getItem(SESSION_KEY)) {
    localStorage.removeItem(CURRENT_KEY);
    return "launcher";
  }
  return isLauncherMode() ? "launcher" : "app";
}

/** 回到开始页（关闭当前"文件"）：清掉当前工作区指针、会话与脏标记后整页 reload */
export function enterLauncher(): void {
  localStorage.removeItem(CURRENT_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  clearDirty();
  location.reload();
}

/** 切换工作区：写当前 id + 会话标记后整页 reload；新打开的工作区视为干净（未修改） */
export function switchWorkspace(id: string): void {
  if (!isLauncherMode() && id === getCurrentWorkspace().id) return;
  localStorage.setItem(CURRENT_KEY, id);
  sessionStorage.setItem(SESSION_KEY, "1");
  clearDirty();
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
 * 删除工作区及其数据库。
 * 删除当前工作区 = 登记待删 + 回到开始页（reload 后由 processPendingDeletes 清库）。
 * 启动页模式下没有"当前工作区"（getCurrentWorkspace 会回退到列表首项），一律直接删库。
 */
export async function deleteWorkspace(id: string): Promise<void> {
  saveRegistry(listWorkspaces().filter((w) => w.id !== id));
  if (!isLauncherMode() && id === getCurrentWorkspace().id) {
    localStorage.setItem(PENDING_DELETE_KEY, JSON.stringify([dbNameFor(id)]));
    enterLauncher();
    return;
  }
  await Dexie.delete(dbNameFor(id));
}
