"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { ChevronLeft, ChevronRight, FolderInput, Trash2 } from "lucide-react";
import { db, type Photo } from "@/lib/db";
import { assignPinToAlbum, deletePhoto } from "@/lib/pins";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhotoThumb } from "@/components/photo-thumb";
import { useAppStore } from "@/store/app-store";

const dateFmt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });
const timeFmt = new Intl.DateTimeFormat("zh-CN", { timeStyle: "short" });

/** 把当前照片所属图钉分配到相册（级联到图钉下所有照片）；显示的是当前照片自己的分组 */
function AlbumAssign({ photo }: { photo: Photo }) {
  const albums = useLiveQuery(() => db.albums.orderBy("createdAt").toArray(), []);
  const pin = useLiveQuery(
    () => (photo.pinId ? db.pins.get(photo.pinId) : undefined),
    [photo.pinId],
  );

  if (!photo.pinId || !pin) return null;

  const currentAlbum = albums?.find((a) => a.id === photo.albumId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="sm" aria-label="分配到相册" />
        }
      >
        <FolderInput /> {currentAlbum?.name ?? "未分组"}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => assignPinToAlbum(pin.id, null)}>
          未分组
        </DropdownMenuItem>
        {albums?.map((album) => (
          <DropdownMenuItem
            key={album.id}
            onClick={() => assignPinToAlbum(pin.id, album.id)}
          >
            {album.name}
            {album.id === photo.albumId && <span className="ml-auto">✓</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 照片灯箱：大图 + 图钉标题/照片备注编辑 + 删除 + 同图钉内前后翻页 */
export function PhotoLightbox() {
  const photoId = useAppStore((s) => s.lightboxPhotoId);
  const openLightbox = useAppStore((s) => s.openLightbox);

  const photo = useLiveQuery(
    () => (photoId ? db.photos.get(photoId) : undefined),
    [photoId],
  );
  const pin = useLiveQuery(
    () => (photo?.pinId ? db.pins.get(photo.pinId) : undefined),
    [photo?.pinId],
  );
  const pinPhotos = useLiveQuery(
    () =>
      photo?.pinId
        ? db.photos.where("pinId").equals(photo.pinId).sortBy("takenAt")
        : Promise.resolve([] as Photo[]),
    [photo?.pinId],
  );

  const index = pinPhotos?.findIndex((p) => p.id === photoId) ?? -1;
  const prev = index > 0 ? pinPhotos![index - 1] : null;
  const next =
    pinPhotos && index >= 0 && index < pinPhotos.length - 1
      ? pinPhotos[index + 1]
      : null;

  async function handleDelete() {
    if (!photo) return;
    if (!window.confirm("删除这张照片？此操作不可撤销。")) return;
    const nextId = next?.id ?? prev?.id ?? null;
    await deletePhoto(photo.id);
    openLightbox(nextId);
  }

  return (
    <Dialog open={!!photoId} onOpenChange={(open) => !open && openLightbox(null)}>
      <DialogContent className="gap-3 sm:max-w-3xl" showCloseButton>
        <DialogTitle className="sr-only">查看照片</DialogTitle>
        {photo && (
          <>
            <div className="relative flex items-center justify-center overflow-hidden rounded-lg bg-muted">
              <PhotoThumb
                photo={photo}
                kind="full"
                className="max-h-[70vh] w-full object-contain"
              />
              {prev && (
                <Button
                  variant="secondary"
                  size="icon"
                  className="absolute left-2 top-1/2 -translate-y-1/2"
                  onClick={() => openLightbox(prev.id)}
                  aria-label="上一张"
                >
                  <ChevronLeft />
                </Button>
              )}
              {next && (
                <Button
                  variant="secondary"
                  size="icon"
                  className="absolute right-2 top-1/2 -translate-y-1/2"
                  onClick={() => openLightbox(next.id)}
                  aria-label="下一张"
                >
                  <ChevronRight />
                </Button>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
              <span>
                {dateFmt.format(new Date(photo.takenAt))}{" "}
                {timeFmt.format(new Date(photo.takenAt))}
                {pinPhotos && pinPhotos.length > 1 && (
                  <span className="ml-2">
                    {index + 1} / {pinPhotos.length}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1">
                <AlbumAssign photo={photo} />
                <Button variant="ghost" size="sm" onClick={handleDelete}>
                  <Trash2 /> 删除
                </Button>
              </span>
            </div>
            {pin && (
              <Input
                key={`pin-${pin.id}-${pin.name ?? ""}`}
                defaultValue={pin.name ?? ""}
                placeholder="图钉标题…"
                className="font-medium"
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (name !== (pin.name ?? "")) {
                    db.pins.update(pin.id, { name: name || undefined });
                  }
                }}
              />
            )}
            <Input
              key={`${photo.id}-${photo.note ?? ""}`}
              defaultValue={photo.note ?? ""}
              placeholder="添加备注…"
              onBlur={(e) => {
                const note = e.target.value.trim();
                if (note !== (photo.note ?? "")) {
                  db.photos.update(photo.id, { note: note || undefined });
                }
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
