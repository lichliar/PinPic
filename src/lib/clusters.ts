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

export function filterPinsByAlbum(pins: Pin[], activeAlbumId: string | "all") {
  return pins.filter(
    (p) => activeAlbumId === "all" || p.albumId === activeAlbumId,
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
