"use client";

import { useState } from "react";
import { Check, ChevronDown, House, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { exportBackup } from "@/lib/backup";
import { isDirty } from "@/lib/dirty";
import {
  createWorkspace,
  deleteWorkspace,
  enterLauncher,
  getCurrentWorkspace,
  listWorkspaces,
  renameWorkspace,
  switchWorkspace,
  type Workspace,
} from "@/lib/workspaces";

/** 侧栏头部的工作区切换器：显示当前工作区名称，提供切换/新建/重命名/删除/回到开始页 */
export function WorkspaceSwitcher() {
  // 切换工作区会整页 reload，列表只需本地维护（重命名/删除不走 reload）
  const [workspaces, setWorkspaces] = useState<Workspace[]>(listWorkspaces);
  const [currentId, setCurrentId] = useState(() => getCurrentWorkspace().id);
  const current = workspaces.find((w) => w.id === currentId) ?? workspaces[0];
  /** 有未保存更改时挂起的离开动作（切换/新建/回开始页），等对话框裁决 */
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

  /** 离开当前工作区前的脏检查：干净直接执行，否则弹保存提示 */
  function requestLeave(action: () => void) {
    if (!isDirty()) return action();
    setPendingLeave(() => action);
  }

  function handleCreate() {
    const name = window.prompt("新工作区名称：")?.trim();
    if (!name) return;
    requestLeave(() => switchWorkspace(createWorkspace(name).id));
  }

  function handleRename() {
    const name = window.prompt("重命名工作区：", current.name)?.trim();
    if (!name || name === current.name) return;
    renameWorkspace(current.id, name);
    setWorkspaces(listWorkspaces());
  }

  async function handleDelete(ws: Workspace) {
    const isCurrent = ws.id === current.id;
    if (
      !window.confirm(
        `删除工作区「${ws.name}」？其中的照片和图钉将一并删除，不可恢复。` +
          (isCurrent ? "\n这是当前工作区，删除后将回到开始页。" : ""),
      )
    )
      return;
    try {
      await deleteWorkspace(ws.id);
      // 删除当前工作区会触发 reload，下面的状态更新只针对非当前工作区
      setWorkspaces(listWorkspaces());
      setCurrentId(getCurrentWorkspace().id);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "删除失败");
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-between"
              title="当前工作区"
            />
          }
        >
          <span className="truncate">{current?.name}</span>
          <ChevronDown className="shrink-0 opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-56">
          {workspaces.map((ws) => (
            <DropdownMenuItem
              key={ws.id}
              onClick={() => requestLeave(() => switchWorkspace(ws.id))}
            >
              <Check className={ws.id === current?.id ? "" : "opacity-0"} />
              <span className="truncate">{ws.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleCreate}>
            <Plus /> 新建工作区…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleRename}>
            <Pencil /> 重命名当前工作区…
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={workspaces.length === 0}>
              <Trash2 /> 删除工作区
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {workspaces.map((ws) => (
                <DropdownMenuItem
                  key={ws.id}
                  variant="destructive"
                  onClick={() => handleDelete(ws)}
                >
                  <span className="truncate">{ws.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => requestLeave(enterLauncher)}>
            <House /> 回到开始页
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 未保存更改的离开确认：保存 ZIP / 不保存 / 取消 */}
      <Dialog
        open={pendingLeave !== null}
        onOpenChange={(open) => {
          if (!open) setPendingLeave(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>有未保存的更改</DialogTitle>
            <DialogDescription>
              当前工作区「{current?.name}」有尚未保存为 ZIP 的更改，离开前是否保存？
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingLeave(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const action = pendingLeave;
                setPendingLeave(null);
                action?.();
              }}
            >
              不保存
            </Button>
            <Button
              onClick={async () => {
                const action = pendingLeave;
                setPendingLeave(null);
                await exportBackup();
                action?.();
              }}
            >
              保存 ZIP 并继续
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
