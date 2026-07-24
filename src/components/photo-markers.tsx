"use client";

import { useEffect, useMemo, useState } from "react";
import Supercluster from "supercluster";
import type { Feature, Point } from "geojson";
import { MapPin } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Photo } from "@/lib/db";
import {
  MapMarker,
  MarkerContent,
  MarkerPopup,
  useMap,
} from "@/components/ui/map";
import { PhotoThumb } from "@/components/photo-thumb";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

const dateFmt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" });

interface PointProps {
  pinId: string;
  count: number;
  coverId: string;
}

type PinFeature = Feature<Point, PointProps>;
type ClusterOrPoint =
  | Feature<Point, Supercluster.ClusterProperties>
  | PinFeature;

function newestFirst(photos: Photo[]) {
  return [...photos].sort((a, b) => b.takenAt - a.takenAt);
}

function PinPopup({ photos }: { photos: Photo[] }) {
  const openLightbox = useAppStore((s) => s.openLightbox);
  const sorted = newestFirst(photos);
  const cover = sorted[0];
  return (
    <div className="w-52 overflow-hidden rounded-lg border bg-popover shadow-md">
      <PhotoThumb photo={cover} className="h-32 w-full object-cover" />
      <div className="flex items-center justify-between gap-2 p-2.5">
        <div>
          <p className="text-xs text-muted-foreground">
            {dateFmt.format(new Date(cover.takenAt))}
          </p>
          <p className="text-sm font-medium">共 {photos.length} 张</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => openLightbox(cover.id)}>
          查看
        </Button>
      </div>
    </div>
  );
}

/** 地图上的照片图钉：supercluster 聚类 + HTML 照片标记 */
export function PhotoMarkers() {
  const { map } = useMap();
  const pins = useLiveQuery(() => db.pins.toArray(), []);
  const photos = useLiveQuery(() => db.photos.toArray(), []);
  const activeAlbumId = useAppStore((s) => s.activeAlbumId);
  const selectedPinId = useAppStore((s) => s.selectedPinId);
  const selectPin = useAppStore((s) => s.selectPin);

  const photosByPin = useMemo(() => {
    const map = new Map<string, Photo[]>();
    for (const photo of photos ?? []) {
      if (!photo.pinId) continue;
      const list = map.get(photo.pinId) ?? [];
      list.push(photo);
      map.set(photo.pinId, list);
    }
    return map;
  }, [photos]);

  const visiblePins = useMemo(
    () =>
      (pins ?? []).filter(
        (p) => activeAlbumId === "all" || p.albumId === activeAlbumId,
      ),
    [pins, activeAlbumId],
  );

  // 有照片的图钉进入聚类索引；空图钉（manual）直接渲染小图标
  const index = useMemo(() => {
    const pts: PinFeature[] = [];
    for (const pin of visiblePins) {
      const pinPhotos = photosByPin.get(pin.id);
      if (!pinPhotos?.length) continue;
      pts.push({
        type: "Feature",
        properties: {
          pinId: pin.id,
          count: pinPhotos.length,
          coverId: newestFirst(pinPhotos)[0].id,
        },
        geometry: { type: "Point", coordinates: [pin.lng, pin.lat] },
      });
    }
    const sc = new Supercluster<PointProps>({ radius: 60, maxZoom: 16 });
    sc.load(pts);
    return sc;
  }, [visiblePins, photosByPin]);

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
            <MarkerPopup closeButton>
              <PinPopup photos={pinPhotos} />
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
          <MarkerPopup closeButton>
            <div className="w-44 rounded-lg border bg-popover p-3 text-sm shadow-md">
              <p className="font-medium">空图钉</p>
              <p className="mt-1 text-xs text-muted-foreground">
                选中它后点击「上传照片」，或从待定位托盘拖照片过来
              </p>
            </div>
          </MarkerPopup>
        </MapMarker>
      ))}
    </>
  );
}
