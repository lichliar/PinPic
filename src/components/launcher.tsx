"use client";

import { useEffect, useRef, useState } from "react";
import { ArchiveRestore, FolderOpen, MapPin, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { importBackupAsWorkspace } from "@/lib/import-ui";
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  migrateLegacyIfNeeded,
  switchWorkspace,
  type Workspace,
} from "@/lib/workspaces";

/** 开始页（CAD 式空状态）：打开 ZIP 备份 / 新建空白 / 打开历史工作区 */
export default function Launcher() {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>(listWorkspaces);

  // 旧版单库数据迁移：检测到历史 "pinpic" 库时补登记为普通工作区
  useEffect(() => {
    migrateLegacyIfNeeded().then((migrated) => {
      if (migrated) setWorkspaces(listWorkspaces());
    });
  }, []);

  function handleCreate() {
    const name = window.prompt("新工作区名称：")?.trim();
    if (!name) return;
    switchWorkspace(createWorkspace(name).id);
  }

  async function handleDelete(ws: Workspace) {
    if (
      !window.confirm(
        `删除工作区「${ws.name}」？其中的照片和图钉将一并删除，不可恢复。`,
      )
    )
      return;
    try {
      await deleteWorkspace(ws.id);
      setWorkspaces(listWorkspaces());
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "删除失败");
    }
  }

  return (
    <div className="flex h-dvh items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-md rounded-2xl border bg-background p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <MapPin className="size-6" />
          </div>
          <h1 className="text-xl font-bold">Pinpic</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            把你的照片钉在地图上。打开一个 ZIP 备份或工作区开始。
          </p>
        </div>

        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={() => importInputRef.current?.click()}>
            <ArchiveRestore /> 打开 ZIP 备份…
          </Button>
          <Button variant="secondary" onClick={handleCreate}>
            <Plus /> 新建空白工作区
          </Button>
        </div>

        <div className="mt-6">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            历史工作区
          </p>
          {workspaces.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
              暂无历史工作区
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {workspaces.map((ws) => (
                <li key={ws.id} className="flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    className="flex flex-1 items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-accent rounded-l-lg"
                    onClick={() => switchWorkspace(ws.id)}
                  >
                    <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{ws.name}</span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`删除工作区 ${ws.name}`}
                    onClick={() => handleDelete(ws)}
                  >
                    <Trash2 className="size-4 text-muted-foreground" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          工作区即 ZIP 文件的工作副本，退出前记得保存；所有数据仅保存在本浏览器中
        </p>

        <input
          ref={importInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) importBackupAsWorkspace(file);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
