"use client";

import { useEffect, useMemo, useState } from "react";
import Supercluster from "supercluster";
import { ImagePlus, MapPin, Trash2 } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Photo, type Pin } from "@/lib/db";
import {
  MapMarker,
  MarkerContent,
  MarkerPopup,
  useMap,
} from "@/components/ui/map";
import { PhotoThumb } from "@/components/photo-thumb";
import { Button } from "@/components/ui/button";
import { deletePin } from "@/lib/pins";
import { useAppStore } from "@/store/app-store";
import {
  buildClusterIndex,
  filterHiddenGroups,
  filterVisiblePins,
  groupPhotosByPin,
  newestFirst,
  type ClusterOrPoint,
  type PointProps,
} from "@/lib/clusters";
import { cn } from "@/lib/utils";

const dateFmt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" });

/** 删除图钉（照片退回待定位），弹窗内共用 */
function useDeletePin() {
  const selectPin = useAppStore((s) => s.selectPin);
  return async (pinId: string) => {
    if (!window.confirm("删除这个图钉？其照片会退回待定位，不会被删除。")) return;
    await deletePin(pinId);
    selectPin(null);
  };
}

/** 图钉标题 + 备注的只读展示；编辑在「查看」灯箱里做（空图钉退回到 pin.note） */
function PinAnnotation({ pin, photo }: { pin: Pin; photo?: Photo }) {
  const note = photo?.note?.trim() || pin.note?.trim();
  if (!pin.name && !note) return null;
  return (
    <div>
      {pin.name && <h3 className="leading-tight font-semibold">{pin.name}</h3>}
      {note && (
        <p className="mt-0.5 line-clamp-3 text-xs text-muted-foreground">{note}</p>
      )}
    </div>
  );
}

/** 图钉的 rich popup：封面大图（空图钉显示暂无照片）+ 标题/备注展示 + 操作（参考 mapcn rich popups） */
function PinPopup({ pin, photos }: { pin: Pin; photos: Photo[] }) {
  const openLightbox = useAppStore((s) => s.openLightbox);
  const selectPin = useAppStore((s) => s.selectPin);
  const requestPhotoUpload = useAppStore((s) => s.requestPhotoUpload);
  const onDeletePin = useDeletePin();
  const sorted = newestFirst(photos);
  const [index, setIndex] = useState(0);
  const current = sorted[Math.min(index, sorted.length - 1)] as Photo | undefined;
  return (
    <div>
      {current ? (
        <div className="relative h-32 overflow-hidden rounded-t-md">
          <PhotoThumb photo={current} className="h-full w-full object-cover" />
        </div>
      ) : (
        <div className="flex h-32 flex-col items-center justify-center gap-1.5 rounded-t-md bg-muted text-muted-foreground">
          <ImagePlus className="size-6" />
          <p className="text-xs">暂无照片</p>
        </div>
      )}
      {sorted.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b p-1.5">
          {sorted.map((photo, i) => (
            <button
              key={photo.id}
              type="button"
              aria-label={`第 ${i + 1} 张`}
              onClick={() => setIndex(i)}
              className={cn(
                "shrink-0 overflow-hidden rounded transition-opacity",
                i === index
                  ? "ring-2 ring-primary"
                  : "opacity-60 hover:opacity-100",
              )}
            >
              <PhotoThumb photo={photo} className="size-10 object-cover" />
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2 p-3">
        {current && (
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {dateFmt.format(new Date(current.takenAt))}
            {sorted.length > 1 && ` · 第 ${index + 1} / ${sorted.length} 张`}
          </p>
        )}
        <PinAnnotation pin={pin} photo={current} />
        <div className="flex items-center justify-end gap-1 pt-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="删除图钉"
            onClick={() => onDeletePin(pin.id)}
          >
            <Trash2 className="text-destructive" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              // 上传目标取自全局 selectedPinId（app-shell handleFiles），先确保选中本图钉
              selectPin(pin.id);
              requestPhotoUpload();
            }}
          >
            上传照片
          </Button>
          {current && (
            <Button size="sm" variant="secondary" onClick={() => openLightbox(current.id)}>
              查看
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** 地图上的照片图钉：supercluster 聚类 + HTML 照片标记 */
export function PhotoMarkers() {
  const { map } = useMap();
  const pins = useLiveQuery(() => db.pins.toArray(), []);
  const photos = useLiveQuery(() => db.photos.toArray(), []);
  const hiddenGroupIds = useAppStore((s) => s.hiddenGroupIds);
  const selectedPinId = useAppStore((s) => s.selectedPinId);
  const selectPin = useAppStore((s) => s.selectPin);
  const setPopupOpen = useAppStore((s) => s.setPopupOpen);

  const allPhotosByPin = useMemo(() => groupPhotosByPin(photos ?? []), [photos]);

  // 地图显隐按分组控制：被隐藏分组的照片不进聚类，count/cover 只统计可见照片
  const photosByPin = useMemo(
    () => groupPhotosByPin(filterHiddenGroups(photos ?? [], hiddenGroupIds)),
    [photos, hiddenGroupIds],
  );

  const visiblePins = useMemo(
    () => filterVisiblePins(pins ?? [], photosByPin, allPhotosByPin),
    [pins, photosByPin, allPhotosByPin],
  );

  // 有照片的图钉进入聚类索引；空图钉（manual）直接渲染小图标
  const index = useMemo(
    () => buildClusterIndex(visiblePins, photosByPin),
    [visiblePins, photosByPin],
  );

  const [clusters, setClusters] = useState<ClusterOrPoint[]>([]);

  useEffect(() => {
    if (!map) return;
    const update = () => {
      const b = map.getBounds();
      setClusters(
        index.getClusters(
          [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
          Math.floor(map.getZoom()),
        ) as ClusterOrPoint[],
      );
    };
    update();
    map.on("moveend", update);
    return () => {
      map.off("moveend", update);
    };
  }, [map, index]);

  const photoById = useMemo(
    () => new Map((photos ?? []).map((p) => [p.id, p])),
    [photos],
  );
  const pinById = useMemo(
    () => new Map((pins ?? []).map((p) => [p.id, p])),
    [pins],
  );

  if (!pins || !photos) return null;

  const emptyPins = visiblePins.filter((p) => !photosByPin.get(p.id)?.length);

  return (
    <>
      {clusters.map((c) => {
        const [lng, lat] = c.geometry.coordinates;
        const props = c.properties as Supercluster.ClusterProperties & PointProps;

        if (props.cluster) {
          const coverPhoto = photoById.get(props.coverId);
          return (
            <MapMarker
              key={`cluster-${props.cluster_id}`}
              longitude={lng}
              latitude={lat}
              onClick={() => {
                const zoom = index.getClusterExpansionZoom(props.cluster_id);
                map?.easeTo({ center: [lng, lat], zoom, duration: 500 });
              }}
            >
              <MarkerContent>
                <div className="relative flex items-center justify-center">
                  {coverPhoto ? (
                    <PhotoThumb
                      photo={coverPhoto}
                      className="size-12 rounded-full border-2 border-primary object-cover opacity-80 shadow-lg"
                    />
                  ) : (
                    <div className="size-12 rounded-full border-2 border-primary bg-muted shadow-lg" />
                  )}
                  <span className="absolute flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow">
                    {props.point_count_abbreviated}
                  </span>
                </div>
              </MarkerContent>
            </MapMarker>
          );
        }

        const pin = pinById.get(props.pinId);
        const pinPhotos = photosByPin.get(props.pinId);
        if (!pin || !pinPhotos?.length) return null;
        const cover = photoById.get(props.coverId) ?? newestFirst(pinPhotos)[0];
        return (
          <MapMarker
            key={pin.id}
            longitude={pin.lng}
            latitude={pin.lat}
            draggable
            onClick={() => selectPin(pin.id)}
            onDragEnd={({ lng, lat }: { lng: number; lat: number }) =>
              db.pins.update(pin.id, { lng, lat })
            }
          >
            <MarkerContent>
              <div className="relative">
                <PhotoThumb
                  photo={cover}
                  className={cn(
                    "size-11 rounded-full border-2 border-background object-cover shadow-md transition-transform hover:scale-110",
                    selectedPinId === pin.id && "ring-2 ring-primary ring-offset-2",
                  )}
                />
                {pinPhotos.length > 1 && (
                  <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground shadow">
                    {pinPhotos.length}
                  </span>
                )}
              </div>
            </MarkerContent>
            <MarkerPopup
              closeButton
              className="w-60 overflow-hidden p-0"
              onOpenChange={(open) => setPopupOpen(pin.id, open)}
            >
              <PinPopup pin={pin} photos={pinPhotos} />
            </MarkerPopup>
          </MapMarker>
        );
      })}

      {/* 空图钉（手动创建、还没挂照片） */}
      {emptyPins.map((pin) => (
        <MapMarker
          key={pin.id}
          longitude={pin.lng}
          latitude={pin.lat}
          draggable
          onClick={() => selectPin(pin.id)}
          onDragEnd={({ lng, lat }: { lng: number; lat: number }) =>
            db.pins.update(pin.id, { lng, lat })
          }
        >
          <MarkerContent>
            <div
              className={cn(
                "flex size-9 items-center justify-center rounded-full border-2 border-dashed border-primary bg-background/90 text-primary shadow",
                selectedPinId === pin.id && "ring-2 ring-primary ring-offset-2",
              )}
            >
              <MapPin className="size-4" />
            </div>
          </MarkerContent>
          <MarkerPopup
            closeButton
            className="w-60 overflow-hidden p-0"
            onOpenChange={(open) => setPopupOpen(pin.id, open)}
          >
            <PinPopup pin={pin} photos={[]} />
          </MarkerPopup>
        </MapMarker>
      ))}
    </>
  );
}
