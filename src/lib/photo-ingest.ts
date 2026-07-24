import exifr from "exifr";
import imageCompression from "browser-image-compression";
import { db, type Photo, type Pin } from "@/lib/db";
import { findNearbyPin } from "@/lib/geo";

export interface IngestResult {
  placed: number;
  unlocated: number;
  skipped: number;
}

const isHeic = (file: File) =>
  file.type === "image/heic" ||
  file.type === "image/heif" ||
  /\.hei[cf]$/i.test(file.name);

/** Safari 旧版本 canvas 不能编码 WebP，探测一次后回退 JPEG */
let webpSupported: boolean | null = null;
function getImageType(): string {
  if (webpSupported === null) {
    try {
      webpSupported = document
        .createElement("canvas")
        .toDataURL("image/webp")
        .startsWith("data:image/webp");
    } catch {
      webpSupported = false;
    }
  }
  return webpSupported ? "image/webp" : "image/jpeg";
}

async function compress(
  file: File,
  maxWidthOrHeight: number,
  initialQuality: number,
): Promise<Blob> {
  const result = await imageCompression(file, {
    maxWidthOrHeight,
    initialQuality,
    fileType: getImageType(),
    useWebWorker: true,
    // 保留原图方向：压缩库会按 EXIF orientation 绘制后丢弃 EXIF
    preserveExif: false,
  });
  return result;
}

async function blobDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(blob);
  const dims = { width: bmp.width, height: bmp.height };
  bmp.close();
  return dims;
}

interface ExifData {
  latitude?: number;
  longitude?: number;
  DateTimeOriginal?: Date;
  CreateDate?: Date;
}

export interface IngestOptions {
  /** 指定后所有照片直接挂到该图钉（忽略 GPS 吸附） */
  pinId?: string;
  onProgress?: (done: number, total: number) => void;
}

/**
 * 上传管线：EXIF → 压缩双尺寸 → 吸附已有图钉或新建 → 事务写入。
 * onProgress 每处理完一个文件回调一次（含跳过）。
 */
export async function ingestFiles(
  files: File[],
  options: IngestOptions = {},
): Promise<IngestResult> {
  const { pinId: forcedPinId, onProgress } = options;
  const result: IngestResult = { placed: 0, unlocated: 0, skipped: 0 };
  const total = files.length;
  let done = 0;

  // 请求持久化存储，降低浏览器自动清理风险
  navigator.storage?.persist?.().catch(() => {});

  // 批量上传期间在内存里维护图钉列表，同批照片也能吸附到刚建的图钉
  const pins = await db.pins.toArray();

  for (const file of files) {
    done += 1;
    try {
      if (!file.type.startsWith("image/") || isHeic(file)) {
        result.skipped += 1;
        continue;
      }

      // 注意：exifr 的 pick 是白名单，会把 GPS 也过滤掉，所以不能用 pick 限定字段
      const exif = (await exifr
        .parse(file, { gps: true })
        .catch(() => null)) as ExifData | null;

      const takenAt =
        exif?.DateTimeOriginal?.getTime() ??
        exif?.CreateDate?.getTime() ??
        file.lastModified;

      const [blob, thumbBlob] = await Promise.all([
        compress(file, 2048, 0.8),
        compress(file, 320, 0.7),
      ]);
      const { width, height } = await blobDimensions(blob);

      const hasGps =
        typeof exif?.latitude === "number" &&
        typeof exif?.longitude === "number" &&
        Number.isFinite(exif.latitude) &&
        Number.isFinite(exif.longitude);

      const photo: Photo = {
        id: crypto.randomUUID(),
        pinId: null,
        albumId: null,
        takenAt,
        originalLng: hasGps ? exif!.longitude : undefined,
        originalLat: hasGps ? exif!.latitude : undefined,
        width,
        height,
        originalName: file.name,
        blob,
        thumbBlob,
        createdAt: Date.now(),
      };

      await db.transaction("rw", db.pins, db.photos, async () => {
        if (forcedPinId) {
          const pin = await db.pins.get(forcedPinId);
          photo.pinId = forcedPinId;
          photo.albumId = pin?.albumId ?? null;
          result.placed += 1;
        } else if (hasGps) {
          let pin = findNearbyPin(pins, exif!.longitude!, exif!.latitude!);
          if (!pin) {
            pin = {
              id: crypto.randomUUID(),
              lng: exif!.longitude!,
              lat: exif!.latitude!,
              albumId: null,
              source: "auto",
              createdAt: Date.now(),
            } satisfies Pin;
            await db.pins.add(pin);
            pins.push(pin);
          }
          photo.pinId = pin.id;
          photo.albumId = pin.albumId;
          result.placed += 1;
        } else {
          result.unlocated += 1;
        }
        await db.photos.add(photo);
      });
    } catch {
      result.skipped += 1;
    } finally {
      onProgress?.(done, total);
    }
  }

  return result;
}
