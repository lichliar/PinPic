"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { exportBackup, getStorageUsage } from "@/lib/backup";
import { importBackupAsWorkspace, runImportWithPrompts } from "@/lib/import-ui";

/** 工具栏备份菜单：导出/导入 ZIP + 存储用量展示 */
export function BackupMenu() {
  const inputRef = useRef<HTMLInputElement>(null);
  /** 本次文件选择走哪种导入：合并进当前空间 / 导入为新工作区 */
  const importModeRef = useRef<"merge" | "workspace">("merge");
  const [usage, setUsage] = useState<{ usedMB: number; quotaMB: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getStorageUsage().then(setUsage);
  }, []);

  async function handleImport(file: File) {
    setBusy(true);
    try {
      if (importModeRef.current === "workspace") {
        await importBackupAsWorkspace(file);
      } else {
        const result = await runImportWithPrompts(file);
        if (result) setUsage(await getStorageUsage());
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        {/* 下拉 trigger 与 Tooltip 的 render 组合在 Base UI 下不可靠，用 aria-label 代替 */}
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label="备份与存储"
            />
          }
        >
          <Archive />
        </DropdownMenuTrigger>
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
            <Download /> 导出备份（ZIP）
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={() => {
              importModeRef.current = "merge";
              inputRef.current?.click();
            }}
          >
            <Upload /> 导入备份（合并到当前空间）…
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onClick={() => {
              importModeRef.current = "workspace";
              inputRef.current?.click();
            }}
          >
            <ArchiveRestore /> 导入备份为新工作区…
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
        ref={inputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImport(file);
          e.target.value = "";
        }}
      />
    </>
  );
}
