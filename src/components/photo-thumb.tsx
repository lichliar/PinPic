"use client";

import { useEffect, useState } from "react";
import type { Photo } from "@/lib/db";
import { acquireBlobUrl, releaseBlobUrl } from "@/lib/blob-urls";
import { cn } from "@/lib/utils";

interface PhotoThumbProps {
  photo: Photo;
  kind?: "thumb" | "full";
  className?: string;
  alt?: string;
}

/** 照片 Blob 的唯一渲染出口，object URL 由 blob-urls 缓存统一管理 */
export function PhotoThumb({ photo, kind = "thumb", className, alt }: PhotoThumbProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const blob = kind === "thumb" ? photo.thumbBlob : photo.blob;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- object URL 创建属于外部系统同步
    setUrl(acquireBlobUrl(photo.id, kind, blob));
    return () => releaseBlobUrl(photo.id, kind);
  }, [photo.id, kind, photo.thumbBlob, photo.blob]);

  if (!url) {
    return <div className={cn("animate-pulse bg-muted", className)} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- blob object URL 无法走 next/image
    <img
      src={url}
      alt={alt ?? photo.note ?? photo.originalName}
      className={className}
      draggable={false}
    />
  );
}
