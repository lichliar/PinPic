import { importBackup, type ImportResult } from "@/lib/backup";
import { PinpicDB } from "@/lib/db";
import {
  createWorkspace,
  dbNameFor,
  deleteWorkspace,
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

/** 把备份导入为一个独立的新工作区，完成后切换过去 */
export async function importBackupAsWorkspace(file: File): Promise<void> {
  const defaultName = file.name.replace(/\.zip$/i, "");
  const name = window.prompt("新工作区名称：", defaultName)?.trim();
  if (!name) return;

  const ws = createWorkspace(name);
  const target = new PinpicDB(dbNameFor(ws.id));
  try {
    const result = await importBackup(file, target);
    target.close();
    window.alert(
      `已创建工作区「${name}」：${result.albums} 个相册、${result.pins} 个图钉、` +
        `${result.photos} 张照片。即将切换过去。`,
    );
    switchWorkspace(ws.id);
  } catch (e) {
    target.close();
    // 清理半成品：注册项 + 已建数据库
    await deleteWorkspace(ws.id).catch(() => {});
    window.alert(e instanceof Error ? e.message : "导入失败");
  }
}
