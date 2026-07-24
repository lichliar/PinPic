/**
 * Blob object URL 统一缓存。
 * 所有 <img> 渲染必须经过这里 acquire/release，禁止组件内直接 URL.createObjectURL，
 * 避免地图移动/列表重渲染时 URL 泄漏或重复创建。
 */

type Kind = "thumb" | "full";

interface Entry {
  url: string;
  refs: number;
}

const cache = new Map<string, Entry>();

function key(photoId: string, kind: Kind) {
  return `${photoId}:${kind}`;
}

export function acquireBlobUrl(
  photoId: string,
  kind: Kind,
  blob: Blob,
): string {
  const k = key(photoId, kind);
  const existing = cache.get(k);
  if (existing) {
    existing.refs += 1;
    return existing.url;
  }
  const url = URL.createObjectURL(blob);
  cache.set(k, { url, refs: 1 });
  return url;
}

export function releaseBlobUrl(photoId: string, kind: Kind) {
  const k = key(photoId, kind);
  const entry = cache.get(k);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs <= 0) {
    URL.revokeObjectURL(entry.url);
    cache.delete(k);
  }
}

/** 删除照片时调用，无论引用计数直接回收该照片的所有 URL */
export function revokePhotoUrls(photoId: string) {
  for (const kind of ["thumb", "full"] as Kind[]) {
    const k = key(photoId, kind);
    const entry = cache.get(k);
    if (entry) {
      URL.revokeObjectURL(entry.url);
      cache.delete(k);
    }
  }
}
