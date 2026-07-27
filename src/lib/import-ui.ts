import { importBackup, type ImportResult } from "@/lib/backup";
import { PinpicDB } from "@/lib/db";
import { isDirty } from "@/lib/dirty";
import {
  createWorkspace,
  dbNameFor,
  deleteWorkspace,
  listWorkspaces,
  switchWorkspace,
} from "@/lib/workspaces";

/** 带确认/结果提示的导入流程，供工具栏备份菜单和空态页共用 */
export async function runImportWithPrompts(file: File): Promise<ImportResult | null> {
  if (!window.confirm("导入将与现有数据合并（不会覆盖），继续？")) return null;
  try {
    const result = await importBackup(file);
    window.alert(
      `导入完成：${result.albums} 个相册、${result.pins} 个图钉、${result.photos} 张照片、` +
        `${result.notes} 个标记、${result.routes} 条路线、${result.drawings} 个绘制`,
    );
    return result;
  } catch (e) {
    window.alert(e instanceof Error ? e.message : "导入失败");
    return null;
  }
}

/**
 * 打开 ZIP 备份：工作区即 ZIP 的工作副本，名字直接取文件名（不含 .zip）。
 * 已存在同名工作区时确认覆盖（旧工作副本连同未保存的更改一并丢弃）。
 */
export async function importBackupAsWorkspace(file: File): Promise<void> {
  if (
    isDirty() &&
    !window.confirm(
      "当前工作区有未保存的更改，打开其他文件将丢失这些更改（可先取消，保存 ZIP 后再打开）。继续？",
    )
  )
    return;

  const name = file.name.replace(/\.zip$/i, "") || file.name;

  const existing = listWorkspaces().find((w) => w.name === name);
  if (
    existing &&
    !window.confirm(`已存在工作区「${name}」，打开此 ZIP 将覆盖其中的数据，继续？`)
  )
    return;
  if (existing) await deleteWorkspace(existing.id).catch(() => {});

  const ws = createWorkspace(name);
  const target = new PinpicDB(dbNameFor(ws.id));
  try {
    await importBackup(file, target);
    target.close();
    switchWorkspace(ws.id);
  } catch (e) {
    target.close();
    // 清理半成品：注册项 + 已建数据库
    await deleteWorkspace(ws.id).catch(() => {});
    window.alert(e instanceof Error ? e.message : "导入失败");
  }
}
