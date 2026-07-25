import { importBackup, type ImportResult } from "@/lib/backup";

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
