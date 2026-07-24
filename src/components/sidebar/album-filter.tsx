"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { db, type Album } from "@/lib/db";
import { createAlbum, deleteAlbum, renameAlbum } from "@/lib/albums";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

function AlbumFormDialog({
  open,
  onOpenChange,
  title,
  initialName,
  submitText,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initialName: string;
  submitText: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Input
          key={String(open)}
          defaultValue={initialName}
          placeholder="相册名称，如「2026 日本行」"
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key === "Enter" && name.trim() && !busy) {
              setBusy(true);
              await onSubmit(name);
              onOpenChange(false);
            }
          }}
        />
        <DialogFooter>
          <Button
            disabled={!name.trim() || busy}
            onClick={async () => {
              setBusy(true);
              await onSubmit(name);
              onOpenChange(false);
            }}
          >
            {submitText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 相册筛选 chips：全部 / 各相册 / 新建，相册自带重命名和删除菜单 */
export function AlbumFilter() {
  const albums = useLiveQuery(() => db.albums.orderBy("createdAt").toArray(), []);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const setActiveAlbum = useAppStore((s) => s.setActiveAlbum);

  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Album | null>(null);

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-3 py-2">
      <button
        onClick={() => setActiveAlbum("all")}
        className={cn(
          "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
          activeAlbumId === "all"
            ? "border-primary bg-primary text-primary-foreground"
            : "bg-background text-muted-foreground hover:text-foreground",
        )}
      >
        全部
      </button>

      {albums?.map((album) => (
        <span key={album.id} className="flex shrink-0 items-center">
          <button
            onClick={() => setActiveAlbum(album.id)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs transition-colors",
              activeAlbumId === album.id
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-background text-muted-foreground hover:text-foreground",
            )}
          >
            {album.name}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  aria-label={`相册 ${album.name} 更多操作`}
                  className="-ml-2 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                />
              }
            >
              <MoreHorizontal className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => setRenaming(album)}>
                <Pencil /> 重命名
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={async () => {
                  if (window.confirm(`删除相册「${album.name}」？照片和图钉会保留，仅解除分组。`)) {
                    if (activeAlbumId === album.id) setActiveAlbum("all");
                    await deleteAlbum(album.id);
                  }
                }}
              >
                <Trash2 /> 删除相册
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      ))}

      <button
        onClick={() => setCreating(true)}
        aria-label="新建相册"
        className="shrink-0 rounded-full border border-dashed p-1.5 text-muted-foreground transition-colors hover:border-primary hover:text-primary"
      >
        <Plus className="size-3.5" />
      </button>

      <AlbumFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="新建相册"
        initialName=""
        submitText="创建"
        onSubmit={async (name) => {
          const album = await createAlbum(name);
          setActiveAlbum(album.id);
        }}
      />
      <AlbumFormDialog
        open={!!renaming}
        onOpenChange={(open) => !open && setRenaming(null)}
        title="重命名相册"
        initialName={renaming?.name ?? ""}
        submitText="保存"
        onSubmit={async (name) => {
          if (renaming) await renameAlbum(renaming.id, name);
        }}
      />
    </div>
  );
}
