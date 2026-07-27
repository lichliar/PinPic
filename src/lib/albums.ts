import { db, type Album } from "@/lib/db";

export async function createAlbum(name: string): Promise<Album> {
  const album: Album = {
    id: crypto.randomUUID(),
    name: name.trim(),
    createdAt: Date.now(),
  };
  await db.albums.add(album);
  return album;
}

export async function renameAlbum(id: string, name: string): Promise<void> {
  await db.albums.update(id, { name: name.trim() });
}

/** 批量把选中照片分配到相册（照片级，不动图钉的 albumId） */
export async function assignPhotosToAlbum(
  photoIds: string[],
  albumId: string | null,
): Promise<void> {
  await db.photos.where("id").anyOf(photoIds).modify({ albumId });
}

/** 删除相册：不删图钉和照片，只解除分组（albumId 置空） */
export async function deleteAlbum(id: string): Promise<void> {
  await db.transaction("rw", db.albums, db.pins, db.photos, async () => {
    await db.albums.delete(id);
    await db.pins.where("albumId").equals(id).modify({ albumId: null });
    await db.photos.where("albumId").equals(id).modify({ albumId: null });
  });
}
