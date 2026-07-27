"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, Download, FileCode, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { exportBackup, getStorageUsage } from "@/lib/backup";
import { exportHtmlViewer } from "@/lib/export-html";
import { importBackupAsWorkspace } from "@/lib/import-ui";
import { ingestFiles } from "@/lib/photo-ingest";

/** 工具栏备份菜单：导出/导入 + 存储用量展示 */
export function BackupMenu() {
  const photoInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const [usage, setUsage] = useState<{ usedMB: number; quotaMB: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getStorageUsage().then(setUsage);
  }, []);

  /** 导入新照片：走与工具栏上传相同的管线，合并进当前空间 */
  async function handlePhotos(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      const result = await ingestFiles(files);
      window.alert(
        `导入完成：${result.placed} 张已定位、${result.unlocated} 张未定位、${result.skipped} 张跳过`,
      );
      setUsage(await getStorageUsage());
    } finally {
      setBusy(false);
    }
  }

  async function handleImportZip(file: File) {
    setBusy(true);
    try {
      await importBackupAsWorkspace(file);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        {/* Tooltip.Trigger 嵌套 render 组合 DropdownMenuTrigger（Base UI 官方组合方式） */}
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label="备份与存储"
                  />
                }
              />
            }
          >
            <Archive />
          </TooltipTrigger>
          <TooltipContent>备份与存储</TooltipContent>
        </Tooltip>
        <DropdownMenuContent>
          <DropdownMenuItem
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await exportBackup();
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download /> 保存（导出 ZIP）
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await exportHtmlViewer();
              } finally {
                setBusy(false);
              }
            }}
          >
            <FileCode /> 导出 HTML 查看器
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={() => photoInputRef.current?.click()}
          >
            <ImagePlus /> 导入新的图片（合并到当前空间）…
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={() => zipInputRef.current?.click()}
          >
            <ArchiveRestore /> 打开 ZIP 备份…
          </DropdownMenuItem>
          {usage && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                本地存储已用 {usage.usedMB} MB / 约 {usage.quotaMB} MB
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handlePhotos([...e.target.files]);
          e.target.value = "";
        }}
      />
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImportZip(file);
          e.target.value = "";
        }}
      />
    </>
  );
}
