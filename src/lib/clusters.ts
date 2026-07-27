import Supercluster from "supercluster";
import type { Feature, Point } from "geojson";
import type { Photo, Pin } from "@/lib/db";

export interface PointProps {
  pinId: string;
  count: number;
  coverId: string;
}

export type PinFeature = Feature<Point, PointProps>;
export type ClusterOrPoint =
  | Feature<Point, Supercluster.ClusterProperties>
  | PinFeature;

export type ClusterIndex = Supercluster<PointProps>;

export function newestFirst(photos: Photo[]) {
  return [...photos].sort((a, b) => b.takenAt - a.takenAt);
}

export function groupPhotosByPin(photos: Photo[]) {
  const map = new Map<string, Photo[]>();
  for (const photo of photos) {
    if (!photo.pinId) continue;
    const list = map.get(photo.pinId) ?? [];
    list.push(photo);
    map.set(photo.pinId, list);
  }
  return map;
}

/** 未分组（albumId 为 null）在筛选/隐藏状态里的分组键 */
export const UNGROUPED = "ungrouped";

/** 时间线/待定位托盘的相册筛选："ungrouped" 匹配未分组照片，否则匹配相册 id */
export function matchesAlbumFilter(photo: Photo, activeAlbumId: string) {
  return activeAlbumId === UNGROUPED
    ? photo.albumId === null
    : photo.albumId === activeAlbumId;
}

/** 地图可见性：被隐藏分组的照片不显示（"ungrouped" 键表示未分组照片） */
export function filterHiddenGroups(photos: Photo[], hiddenGroupIds: Set<string>) {
  if (hiddenGroupIds.size === 0) return photos;
  return photos.filter((p) => !hiddenGroupIds.has(p.albumId ?? UNGROUPED));
}

/**
 * 地图上可见的图钉：有可见照片的图钉 + 从无照片的空 manual 图钉。
 * 全部照片都被隐藏的图钉整个不显示。
 */
export function filterVisiblePins(
  pins: Pin[],
  photosByPin: Map<string, Photo[]>,
  allPhotosByPin: Map<string, Photo[]>,
) {
  return pins.filter(
    (p) =>
      (photosByPin.get(p.id)?.length ?? 0) > 0 ||
      (allPhotosByPin.get(p.id)?.length ?? 0) === 0,
  );
}

/** 有照片的图钉进入聚类索引；空图钉（manual）不进索引，单独渲染 */
export function buildClusterIndex(
  visiblePins: Pin[],
  photosByPin: Map<string, Photo[]>,
): ClusterIndex {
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
}
