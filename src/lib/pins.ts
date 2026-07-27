import { db, type Pin } from "@/lib/db";
import { findNearbyPin } from "@/lib/geo";
import { revokePhotoUrls } from "@/lib/blob-urls";

export async function createManualPin(lng: number, lat: number): Promise<Pin> {
  const pin: Pin = {
    id: crypto.randomUUID(),
    lng,
    lat,
    albumId: null,
    source: "manual",
    createdAt: Date.now(),
  };
  await db.pins.add(pin);
  return pin;
}

/** 把照片放到地图上：吸附 30 米内已有图钉，否则新建 manual 图钉 */
export async function placePhotoOnMap(
  photoId: string,
  lngLat: { lng: number; lat: number },
): Promise<void> {
  await db.transaction("rw", db.pins, db.photos, async () => {
    const pins = await db.pins.toArray();
    let pin = findNearbyPin(pins, lngLat.lng, lngLat.lat);
    if (!pin) {
      pin = {
        id: crypto.randomUUID(),
        lng: lngLat.lng,
        lat: lngLat.lat,
        albumId: null,
        source: "manual",
        createdAt: Date.now(),
      };
      await db.pins.add(pin);
    }
    // 照片已有分组时保留自己的 albumId，否则继承图钉的相册
    const photo = await db.photos.get(photoId);
    await db.photos.update(photoId, {
      pinId: pin.id,
      albumId: photo?.albumId ?? pin.albumId,
    });
  });
}

/** 删除照片并回收 URL；若所属 auto 图钉因此变空则级联删除（manual 图钉保留） */
export async function deletePhoto(photoId: string): Promise<void> {
  revokePhotoUrls(photoId);
  await db.transaction("rw", db.pins, db.photos, async () => {
    const photo = await db.photos.get(photoId);
    if (!photo) return;
    await db.photos.delete(photoId);
    if (photo.pinId) {
      const remaining = await db.photos.where("pinId").equals(photo.pinId).count();
      if (remaining === 0) {
        const pin = await db.pins.get(photo.pinId);
        if (pin?.source === "auto") {
          await db.pins.delete(pin.id);
        }
      }
    }
  });
}

/** 图钉换相册，事务内级联更新其所有照片的冗余 albumId */
export async function assignPinToAlbum(pinId: string, albumId: string | null): Promise<void> {
  await db.transaction("rw", db.pins, db.photos, async () => {
    await db.pins.update(pinId, { albumId });
    await db.photos.where("pinId").equals(pinId).modify({ albumId });
  });
}

/** 删除图钉：其照片退回待定位（pinId 置空，照片级分组 albumId 保留），照片本身保留 */
export async function deletePin(pinId: string): Promise<void> {
  await db.transaction("rw", db.pins, db.photos, async () => {
    await db.photos.where("pinId").equals(pinId).modify({ pinId: null });
    await db.pins.delete(pinId);
  });
}
