"use client";

import { useState } from "react";
import { Check, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import {
  createWorkspace,
  DEFAULT_WORKSPACE,
  deleteWorkspace,
  getCurrentWorkspace,
  listWorkspaces,
  renameWorkspace,
  switchWorkspace,
  type Workspace,
} from "@/lib/workspaces";

/** 侧栏头部的工作区切换器：显示当前工作区名称，提供切换/新建/重命名/删除 */
export function WorkspaceSwitcher() {
  // 切换工作区会整页 reload，列表只需本地维护（重命名/删除不走 reload）
  const [workspaces, setWorkspaces] = useState<Workspace[]>(listWorkspaces);
  const [currentId, setCurrentId] = useState(() => getCurrentWorkspace().id);
  const current = workspaces.find((w) => w.id === currentId) ?? workspaces[0];
  // 默认空间不可删除；删除当前工作区会先切回默认空间
  const deletable = workspaces.filter((w) => w.id !== DEFAULT_WORKSPACE.id);

  function handleCreate() {
    const name = window.prompt("新工作区名称：")?.trim();
    if (!name) return;
    switchWorkspace(createWorkspace(name).id);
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
          (isCurrent ? "\n这是当前工作区，删除后将切回默认空间。" : ""),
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
        <span className="truncate">{current.name}</span>
        <ChevronDown className="shrink-0 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56">
        {workspaces.map((ws) => (
          <DropdownMenuItem key={ws.id} onClick={() => switchWorkspace(ws.id)}>
            <Check className={ws.id === current.id ? "" : "opacity-0"} />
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
          <DropdownMenuSubTrigger disabled={deletable.length === 0}>
            <Trash2 /> 删除工作区
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {deletable.map((ws) => (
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
