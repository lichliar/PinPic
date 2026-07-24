"use client";

import { useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArchiveRestore, ImagePlus, MapPin } from "lucide-react";
import { db } from "@/lib/db";
import { runImportWithPrompts } from "@/lib/import-ui";
import { Button } from "@/components/ui/button";

/** 首次使用空态：无图钉也无照片时显示在地图中央 */
export function EmptyState({ onUpload }: { onUpload: () => void }) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const pinCount = useLiveQuery(() => db.pins.count(), []);
  const photoCount = useLiveQuery(() => db.photos.count(), []);

  if (pinCount === undefined || photoCount === undefined) return null;
  if (pinCount > 0 || photoCount > 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
      <div className="pointer-events-auto mx-4 max-w-sm rounded-2xl border bg-background/95 p-8 text-center shadow-xl backdrop-blur">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MapPin className="size-6" />
        </div>
        <h1 className="text-xl font-bold">Pinpic</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          把你的照片钉在地图上。带定位信息的照片会自动落到拍摄位置。
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={onUpload}>
            <ImagePlus /> 上传第一批照片
          </Button>
          <Button variant="secondary" onClick={() => importInputRef.current?.click()}>
            <ArchiveRestore /> 导入备份
          </Button>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          所有数据仅保存在本浏览器中，不会上传到任何服务器
        </p>
        <input
          ref={importInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) runImportWithPrompts(file);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
