"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { MapPin } from "lucide-react";
import { db } from "@/lib/db";
import { PhotoThumb } from "@/components/photo-thumb";
import { PHOTO_DRAG_TYPE } from "@/components/map-controller";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

/** 待定位托盘：无 GPS 的照片，点击后点地图落位，或直接拖到地图上 */
export function UnlocatedTray() {
  const unlocated = useLiveQuery(
    () => db.photos.filter((p) => p.pinId === null).toArray(),
    [],
  );
  const placingPhotoId = useAppStore((s) => s.placingPhotoId);
  const setPlacingPhotoId = useAppStore((s) => s.setPlacingPhotoId);

  if (!unlocated?.length) return null;

  return (
    <div className="border-b px-3 py-3">
      <h3 className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <MapPin className="size-3.5" />
        待定位（{unlocated.length}）
      </h3>
      <p className="mb-2 text-xs text-muted-foreground">
        这些照片没有定位信息：点击选中后点地图落位，或直接拖到地图上
      </p>
      <div className="grid grid-cols-4 gap-1.5">
        {unlocated.map((photo) => (
          <button
            key={photo.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(PHOTO_DRAG_TYPE, photo.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onClick={() =>
              setPlacingPhotoId(placingPhotoId === photo.id ? null : photo.id)
            }
            className={cn(
              "relative aspect-square cursor-grab overflow-hidden rounded-md focus:outline-none active:cursor-grabbing",
              placingPhotoId === photo.id && "ring-2 ring-primary",
            )}
            title={photo.originalName}
          >
            <PhotoThumb photo={photo} className="size-full object-cover" />
          </button>
        ))}
      </div>
    </div>
  );
}
