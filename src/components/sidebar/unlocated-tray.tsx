"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Check, MapPin } from "lucide-react";
import { db, type Photo } from "@/lib/db";
import { matchesAlbumFilter } from "@/lib/clusters";
import { PhotoThumb } from "@/components/photo-thumb";
import { PHOTO_DRAG_TYPE } from "@/components/map-controller";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

/** 待定位托盘：无 GPS 的照片，点击后点地图落位，或直接拖到地图上；选择模式下点击切换选中 */
export function UnlocatedTray() {
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const unlocated = useLiveQuery(
    () =>
      db.photos
        .filter((p) => p.pinId === null && matchesAlbumFilter(p, activeAlbumId))
        .toArray(),
    [activeAlbumId],
  );
  const placingPhotoId = useAppStore((s) => s.placingPhotoId);
  const setPlacingPhotoId = useAppStore((s) => s.setPlacingPhotoId);
  const selecting = useAppStore((s) => s.selecting);
  const selectedPhotoIds = useAppStore((s) => s.selectedPhotoIds);
  const togglePhotoSelected = useAppStore((s) => s.togglePhotoSelected);
  const selectPhotos = useAppStore((s) => s.selectPhotos);

  // Shift 连选的锚点：上一次点击的照片
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);

  if (!unlocated?.length) return null;

  const visibleIds = unlocated.map((p) => p.id);

  function handleClick(photo: Photo, e: React.MouseEvent) {
    if (!selecting) {
      setPlacingPhotoId(placingPhotoId === photo.id ? null : photo.id);
      return;
    }
    if (e.shiftKey && lastClickedId && lastClickedId !== photo.id) {
      const from = visibleIds.indexOf(lastClickedId);
      const to = visibleIds.indexOf(photo.id);
      if (from !== -1 && to !== -1) {
        const [lo, hi] = from < to ? [from, to] : [to, from];
        selectPhotos(visibleIds.slice(lo, hi + 1));
      }
    } else {
      togglePhotoSelected(photo.id);
    }
    setLastClickedId(photo.id);
  }

  return (
    <div className="border-b px-3 py-3">
      <h3 className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <MapPin className="size-3.5" />
        待定位（{unlocated.length}）
      </h3>
      <p className="mb-2 text-xs text-muted-foreground">
        {selecting
          ? "选择模式：点击选中照片，Shift+点击连选"
          : "这些照片没有定位信息：点击选中后点地图落位，或直接拖到地图上"}
      </p>
      <div className="grid grid-cols-4 gap-1.5">
        {unlocated.map((photo) => {
          const selected = selectedPhotoIds.has(photo.id);
          return (
            <button
              key={photo.id}
              draggable={!selecting}
              onDragStart={(e) => {
                e.dataTransfer.setData(PHOTO_DRAG_TYPE, photo.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onClick={(e) => handleClick(photo, e)}
              className={cn(
                "relative aspect-square overflow-hidden rounded-md focus:outline-none",
                selecting
                  ? selected && "ring-2 ring-primary"
                  : cn(
                      "cursor-grab active:cursor-grabbing",
                      placingPhotoId === photo.id && "ring-2 ring-primary",
                    ),
              )}
              title={photo.originalName}
            >
              <PhotoThumb photo={photo} className="size-full object-cover" />
              {selecting && (
                <span
                  className={cn(
                    "absolute left-1 top-1 flex size-4 items-center justify-center rounded-full border",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-white/80 bg-black/30",
                  )}
                >
                  {selected && <Check className="size-3" />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
