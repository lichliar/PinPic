"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Check } from "lucide-react";
import { db, type Photo, type Pin } from "@/lib/db";
import { matchesAlbumFilter } from "@/lib/clusters";
import { PhotoThumb } from "@/components/photo-thumb";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

const dayFmt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });
const timeFmt = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
});

/** 侧栏时间线：按日分组的照片列表，点击飞到对应位置并打开灯箱；选择模式下点击切换选中 */
export function Timeline() {
  const photos = useLiveQuery(() => db.photos.orderBy("takenAt").reverse().toArray(), []);
  const pins = useLiveQuery(() => db.pins.toArray(), []);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const requestFlyTo = useAppStore((s) => s.requestFlyTo);
  const openLightbox = useAppStore((s) => s.openLightbox);
  const lightboxPhotoId = useAppStore((s) => s.lightboxPhotoId);
  const selecting = useAppStore((s) => s.selecting);
  const selectedPhotoIds = useAppStore((s) => s.selectedPhotoIds);
  const togglePhotoSelected = useAppStore((s) => s.togglePhotoSelected);
  const selectPhotos = useAppStore((s) => s.selectPhotos);

  // Shift 连选的锚点：上一次点击的照片
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);

  const pinById = useMemo(
    () => new Map<string, Pin>((pins ?? []).map((p) => [p.id, p])),
    [pins],
  );

  const groups = useMemo(() => {
    const located = (photos ?? []).filter(
      (p) => p.pinId && matchesAlbumFilter(p, activeAlbumId),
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

  // 当前可见照片的扁平顺序，供 Shift 连选取区间
  const visibleIds = useMemo(
    () => groups.flatMap(([, dayPhotos]) => dayPhotos.map((p) => p.id)),
    [groups],
  );

  if (!photos) return null;

  if (groups.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        {photos.length === 0
          ? "还没有照片，拖一些照片到地图上吧"
          : "当前筛选下没有照片"}
      </p>
    );
  }

  function handleClick(photo: Photo, e: React.MouseEvent) {
    if (!selecting) {
      const pin = pinById.get(photo.pinId!);
      if (pin) requestFlyTo([pin.lng, pin.lat]);
      openLightbox(photo.id);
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
    <div className="space-y-4 px-3 pb-6">
      {groups.map(([day, dayPhotos]) => (
        <section key={day}>
          <h3 className="sticky top-0 z-10 -mx-3 bg-sidebar px-3 py-1.5 text-xs font-medium text-muted-foreground">
            {day}
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            {dayPhotos.map((photo) => {
              const selected = selectedPhotoIds.has(photo.id);
              return (
                <button
                  key={photo.id}
                  className={cn(
                    "group relative aspect-square overflow-hidden rounded-md focus:outline-none",
                    !selecting && lightboxPhotoId === photo.id && "ring-2 ring-primary",
                    selecting && selected && "ring-2 ring-primary",
                  )}
                  title={photo.note ?? photo.originalName}
                  onClick={(e) => handleClick(photo, e)}
                >
                  <PhotoThumb
                    photo={photo}
                    className="size-full object-cover transition-transform group-hover:scale-105"
                  />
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
                  <span className="absolute right-1 bottom-1 rounded bg-black/50 px-1 text-[10px] text-white">
                    {timeFmt.format(new Date(photo.takenAt))}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
