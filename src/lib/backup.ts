import JSZip from "jszip";
import {
  db,
  type Album,
  type Drawing,
  type MapNote,
  type Photo,
  type Pin,
  type PinpicDB,
  type TravelRoute,
} from "@/lib/db";
import { clearDirty } from "@/lib/dirty";
import { getCurrentWorkspace } from "@/lib/workspaces";

/**
 * 备份格式 version 2：
 *   metadata.json   { app:'pinpic', version:2, exportedAt, pins, albums,
 *                     photos(不含 blob), notes, routes, drawings }
 *   photos/{id}.webp|jpg    展示版
 *   thumbs/{id}.webp|jpg    缩略图
 * 照片已是压缩格式，ZIP 用 STORE 不再二次压缩。
 * v1 → v2：新增 notes/routes/drawings；导入 v1 备份时三者缺省为空。
 */

const BACKUP_VERSION = 2;

type PhotoMeta = Omit<Photo, "blob" | "thumbBlob"> & {
  mime: string;
  thumbMime: string;
};

interface BackupMeta {
  app: "pinpic";
  version: number;
  exportedAt: number;
  pins: Pin[];
  albums: Album[];
  photos: PhotoMeta[];
  notes?: MapNote[];
  routes?: TravelRoute[];
  drawings?: Drawing[];
}

const extOf = (mime: string) => (mime === "image/webp" ? "webp" : "jpg");

/** 导出（保存）当前工作区为 ZIP：文件名即工作区名；导出成功视为已保存，清除脏标记 */
export async function exportBackup(): Promise<void> {
  const [pins, albums, photos, notes, routes, drawings] = await Promise.all([
    db.pins.toArray(),
    db.albums.toArray(),
    db.photos.toArray(),
    db.notes.toArray(),
    db.routes.toArray(),
    db.drawings.toArray(),
  ]);

  const zip = new JSZip();
  const meta: BackupMeta = {
    app: "pinpic",
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    pins,
    albums,
    photos: photos.map(({ blob, thumbBlob, ...rest }) => ({
      ...rest,
      mime: blob.type,
      thumbMime: thumbBlob.type,
    })),
    notes,
    routes,
    drawings,
  };
  zip.file("metadata.json", JSON.stringify(meta, null, 2));

  for (const p of photos) {
    zip.file(`photos/${p.id}.${extOf(p.blob.type)}`, p.blob);
    zip.file(`thumbs/${p.id}.${extOf(p.thumbBlob.type)}`, p.thumbBlob);
  }

  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${getCurrentWorkspace().name}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  clearDirty();
}

export interface ImportResult {
  pins: number;
  photos: number;
  albums: number;
  notes: number;
  routes: number;
  drawings: number;
}

/** 导入备份：与现有数据合并；id 冲突时重新生成并重映射所有引用。targetDb 用于导入到指定工作区 */
export async function importBackup(file: File, targetDb?: PinpicDB): Promise<ImportResult> {
  const target = targetDb ?? db;
  const zip = await JSZip.loadAsync(file);
  const metaFile = zip.file("metadata.json");
  if (!metaFile) throw new Error("不是有效的 Pinpic 备份（缺少 metadata.json）");

  const meta = JSON.parse(await metaFile.async("string")) as BackupMeta;
  if (meta.app !== "pinpic") throw new Error("不是 Pinpic 的备份文件");
  if (meta.version > BACKUP_VERSION) {
    throw new Error(`备份版本（v${meta.version}）高于当前应用支持的版本，请升级应用`);
  }

  // 冲突检测与 id 重映射
  const [existingPinIds, existingPhotoIds, existingAlbumIds, existingNoteIds, existingRouteIds, existingDrawingIds] =
    await Promise.all([
      target.pins.toArray().then((a) => new Set(a.map((p) => p.id))),
      target.photos.toArray().then((a) => new Set(a.map((p) => p.id))),
      target.albums.toArray().then((a) => new Set(a.map((p) => p.id))),
      target.notes.toArray().then((a) => new Set(a.map((p) => p.id))),
      target.routes.toArray().then((a) => new Set(a.map((p) => p.id))),
      target.drawings.toArray().then((a) => new Set(a.map((p) => p.id))),
    ]);

  const pinIdMap = new Map<string, string>();
  const photoIdMap = new Map<string, string>();
  const albumIdMap = new Map<string, string>();
  const noteIdMap = new Map<string, string>();
  const routeIdMap = new Map<string, string>();
  const drawingIdMap = new Map<string, string>();
  const remapId = (id: string, existing: Set<string>, map: Map<string, string>): string => {
    if (!map.has(id)) map.set(id, existing.has(id) ? crypto.randomUUID() : id);
    return map.get(id)!;
  };
  const remapNullable = (id: string | null, existing: Set<string>, map: Map<string, string>) =>
    id === null ? null : remapId(id, existing, map);

  const findBlob = async (dir: "photos" | "thumbs", oldId: string, mime: string) => {
    const f = zip.file(`${dir}/${oldId}.${extOf(mime)}`);
    if (!f) throw new Error(`备份文件缺少 ${dir}/${oldId} 的图片数据`);
    return f.async("blob");
  };

  const pins: Pin[] = meta.pins.map((p) => ({
    ...p,
    id: remapId(p.id, existingPinIds, pinIdMap),
    albumId: remapNullable(p.albumId, existingAlbumIds, albumIdMap),
  }));
  const albums: Album[] = meta.albums.map((a) => ({
    ...a,
    id: remapId(a.id, existingAlbumIds, albumIdMap),
    coverPhotoId: a.coverPhotoId
      ? remapId(a.coverPhotoId, existingPhotoIds, photoIdMap)
      : undefined,
  }));
  const photos: Photo[] = await Promise.all(
    meta.photos.map(async ({ mime, thumbMime, ...rest }) => ({
      ...rest,
      id: remapId(rest.id, existingPhotoIds, photoIdMap),
      pinId: remapNullable(rest.pinId, existingPinIds, pinIdMap),
      albumId: remapNullable(rest.albumId, existingAlbumIds, albumIdMap),
      blob: await findBlob("photos", rest.id, mime),
      thumbBlob: await findBlob("thumbs", rest.id, thumbMime),
    })),
  );

  // v1 备份没有这三张表，缺省为空
  const notes: MapNote[] = (meta.notes ?? []).map((n) => ({
    ...n,
    id: remapId(n.id, existingNoteIds, noteIdMap),
  }));
  const routes: TravelRoute[] = (meta.routes ?? []).map((r) => ({
    ...r,
    id: remapId(r.id, existingRouteIds, routeIdMap),
  }));
  const drawings: Drawing[] = (meta.drawings ?? []).map((d) => ({
    ...d,
    id: remapId(d.id, existingDrawingIds, drawingIdMap),
  }));

  await target.transaction(
    "rw",
    [target.pins, target.photos, target.albums, target.notes, target.routes, target.drawings],
    async () => {
      await target.albums.bulkAdd(albums);
      await target.pins.bulkAdd(pins);
      await target.photos.bulkAdd(photos);
      await target.notes.bulkAdd(notes);
      await target.routes.bulkAdd(routes);
      await target.drawings.bulkAdd(drawings);
    },
  );

  return {
    pins: pins.length,
    photos: photos.length,
    albums: albums.length,
    notes: notes.length,
    routes: routes.length,
    drawings: drawings.length,
  };
}

/** 浏览器存储用量（用于工具栏展示） */
export async function getStorageUsage(): Promise<{ usedMB: number; quotaMB: number } | null> {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est?.quota) return null;
    return {
      usedMB: Math.round((est.usage ?? 0) / 1024 / 1024),
      quotaMB: Math.round(est.quota / 1024 / 1024),
    };
  } catch {
    return null;
  }
}
