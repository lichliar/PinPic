"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { FolderInput, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { assignPhotosToAlbum, createAlbum } from "@/lib/albums";
import { matchesAlbumFilter } from "@/lib/clusters";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarFooter } from "@/components/ui/sidebar";
import { AlbumFormDialog } from "@/components/sidebar/album-filter";
import { useAppStore } from "@/store/app-store";

/** 批量选择操作栏：选择模式下固定在侧栏底部，把选中照片批量分配到相册 */
export function SelectionBar() {
  const selecting = useAppStore((s) => s.selecting);
  const selectedPhotoIds = useAppStore((s) => s.selectedPhotoIds);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const setSelecting = useAppStore((s) => s.setSelecting);
  const selectPhotos = useAppStore((s) => s.selectPhotos);
  const clearSelection = useAppStore((s) => s.clearSelection);

  const albums = useLiveQuery(() => db.albums.orderBy("createdAt").toArray(), []);
  const [creating, setCreating] = useState(false);

  if (!selecting) return null;

  const count = selectedPhotoIds.size;

  async function assign(albumId: string | null) {
    if (count === 0) return;
    await assignPhotosToAlbum([...selectedPhotoIds], albumId);
    setSelecting(false); // 退出选择模式时会清空选择
  }

  async function selectAllFiltered() {
    const photos = await db.photos
      .filter((p) => matchesAlbumFilter(p, activeAlbumId))
      .toArray();
    selectPhotos(photos.map((p) => p.id));
  }

  return (
    <SidebarFooter className="gap-2 border-t px-3 py-2.5">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          已选 <span className="font-medium text-foreground">{count}</span> 张
        </span>
        <span className="flex items-center gap-1">
          <Button variant="ghost" size="xs" onClick={selectAllFiltered}>
            全选当前筛选
          </Button>
          <Button variant="ghost" size="xs" onClick={clearSelection} disabled={count === 0}>
            清空
          </Button>
        </span>
      </div>
      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="default"
                size="sm"
                className="flex-1"
                disabled={count === 0}
                aria-label="分配到相册"
              />
            }
          >
            <FolderInput /> 分配到相册
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => assign(null)}>
              未分组
            </DropdownMenuItem>
            {albums?.map((album) => (
              <DropdownMenuItem key={album.id} onClick={() => assign(album.id)}>
                {album.name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setCreating(true)}>
              <Plus /> 新建相册…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="outline" size="sm" onClick={() => setSelecting(false)}>
          完成
        </Button>
      </div>

      <AlbumFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="新建相册"
        initialName=""
        submitText="创建并分配"
        onSubmit={async (name) => {
          const album = await createAlbum(name);
          await assign(album.id);
        }}
      />
    </SidebarFooter>
  );
}
