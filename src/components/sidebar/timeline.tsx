"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Photo, type Pin } from "@/lib/db";
import { PhotoThumb } from "@/components/photo-thumb";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

const dayFmt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });
const timeFmt = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
});

/** 侧栏时间线：按日分组的照片列表，点击飞到对应位置并打开灯箱 */
export function Timeline() {
  const photos = useLiveQuery(() => db.photos.orderBy("takenAt").reverse().toArray(), []);
  const pins = useLiveQuery(() => db.pins.toArray(), []);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const requestFlyTo = useAppStore((s) => s.requestFlyTo);
  const openLightbox = useAppStore((s) => s.openLightbox);
  const lightboxPhotoId = useAppStore((s) => s.lightboxPhotoId);

  const pinById = useMemo(
    () => new Map<string, Pin>((pins ?? []).map((p) => [p.id, p])),
    [pins],
  );

  const groups = useMemo(() => {
    const located = (photos ?? []).filter(
      (p) =>
        p.pinId &&
        (activeAlbumId === "all" || p.albumId === activeAlbumId),
    );
    const map = new Map<string, Photo[]>();
    for (const photo of located) {
      const key = dayFmt.format(new Date(photo.takenAt));
      const list = map.get(key) ?? [];
      list.push(photo);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [photos, activeAlbumId]);

  if (!photos) return null;

  if (groups.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        还没有照片，拖一些照片到地图上吧
      </p>
    );
  }

  return (
    <div className="space-y-4 px-3 pb-6">
      {groups.map(([day, dayPhotos]) => (
        <section key={day}>
          <h3 className="sticky top-0 z-10 -mx-3 bg-sidebar px-3 py-1.5 text-xs font-medium text-muted-foreground">
            {day}
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            {dayPhotos.map((photo) => (
              <button
                key={photo.id}
                className={cn(
                  "group relative aspect-square overflow-hidden rounded-md focus:outline-none",
                  lightboxPhotoId === photo.id && "ring-2 ring-primary",
                )}
                title={photo.note ?? photo.originalName}
                onClick={() => {
                  const pin = pinById.get(photo.pinId!);
                  if (pin) requestFlyTo([pin.lng, pin.lat]);
                  openLightbox(photo.id);
                }}
              >
                <PhotoThumb
                  photo={photo}
                  className="size-full object-cover transition-transform group-hover:scale-105"
                />
                <span className="absolute right-1 bottom-1 rounded bg-black/50 px-1 text-[10px] text-white">
                  {timeFmt.format(new Date(photo.takenAt))}
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
