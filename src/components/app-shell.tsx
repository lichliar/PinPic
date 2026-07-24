"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, MapPinPlus } from "lucide-react";
import { Map, MapControls } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { PhotoMarkers } from "@/components/photo-markers";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { PinDraft } from "@/components/pin-draft";
import { MapClickHandler, MapController } from "@/components/map-controller";
import { Timeline } from "@/components/sidebar/timeline";
import { UnlocatedTray } from "@/components/sidebar/unlocated-tray";
import { AlbumFilter } from "@/components/sidebar/album-filter";
import { BackupMenu } from "@/components/backup-menu";
import { EmptyState } from "@/components/empty-state";
import { ingestFiles } from "@/lib/photo-ingest";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

export default function AppShell() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const addingPin = useAppStore((s) => s.addingPin);
  const setAddingPin = useAppStore((s) => s.setAddingPin);
  const placingPhotoId = useAppStore((s) => s.placingPhotoId);
  const setPlacingPhotoId = useAppStore((s) => s.setPlacingPhotoId);

  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = [...fileList].filter(
      (f) => f.type.startsWith("image/") || /\.hei[cf]$/i.test(f.name),
    );
    if (!files.length) return;
    // 选中了图钉时，上传的照片直接挂到该图钉
    const pinId = useAppStore.getState().selectedPinId ?? undefined;
    setProgress({ done: 0, total: files.length });
    try {
      await ingestFiles(files, {
        pinId,
        onProgress: (done, total) => setProgress({ done, total }),
      });
    } finally {
      setProgress(null);
    }
  }, []);

  // 全窗口拖放上传：必须 preventDefault，否则浏览器会直接打开图片
  useEffect(() => {
    function onDragOver(e: DragEvent) {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    }
    function onDragLeave(e: DragEvent) {
      if (!e.relatedTarget) setDragging(false);
    }
    function onDrop(e: DragEvent) {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDragging(false);
      handleFiles(e.dataTransfer.files);
    }
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleFiles]);

  return (
    <SidebarProvider defaultOpen>
      <SidebarInset className="relative h-dvh">
        <div
          className={cn(
            "relative h-full w-full",
            (addingPin || placingPhotoId) &&
              "[&_.maplibregl-canvas]:cursor-crosshair!",
          )}
        >
          <Map className="h-full w-full" center={[108, 34]} zoom={3}>
            <MapControls position="bottom-right" showZoom showCompass />
            <MapController />
            <MapClickHandler />
            <PhotoMarkers />
            <PinDraft />
          </Map>

          {/* 顶部工具栏 */}
          <div className="absolute top-3 left-3 z-10 flex items-center gap-1 rounded-lg border bg-background/90 p-1 shadow-sm backdrop-blur">
            <span className="px-2 text-sm font-semibold">Pinpic</span>
            <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()}>
              <ImagePlus /> 上传照片
            </Button>
            <Button
              variant={addingPin ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setAddingPin(!addingPin)}
            >
              <MapPinPlus /> 添加图钉
            </Button>
            <BackupMenu />
            <ThemeToggle />
            <SidebarTrigger />
          </div>

          {/* 放置模式提示条 */}
          {(addingPin || placingPhotoId) && (
            <div className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-background/90 px-4 py-1.5 text-sm shadow-sm backdrop-blur">
              {addingPin ? "点击地图任意位置创建图钉" : "点击地图放置这张照片"}
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  addingPin ? setAddingPin(false) : setPlacingPhotoId(null)
                }
              >
                取消
              </Button>
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleFiles(e.target.files);
              e.target.value = "";
            }}
          />

          {/* 拖放遮罩 */}
          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-background/60 backdrop-blur-sm">
              <div className="rounded-xl border-2 border-dashed border-primary bg-background px-8 py-6 text-center shadow-lg">
                <ImagePlus className="mx-auto mb-2 size-8 text-primary" />
                <p className="font-medium">松开以上传照片</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  带定位信息的照片会自动钉在地图上
                </p>
              </div>
            </div>
          )}

          {/* 上传进度 */}
          {progress && (
            <div className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-background/90 px-4 py-2 text-sm shadow-sm backdrop-blur">
              正在处理 {progress.done} / {progress.total} 张照片…
            </div>
          )}
        </div>

        <PhotoLightbox />
        <EmptyState onUpload={() => inputRef.current?.click()} />
      </SidebarInset>

      <Sidebar side="right">
        <SidebarHeader className="border-b px-3 py-2.5">
          <span className="text-sm font-semibold">照片时间线</span>
          <AlbumFilter />
        </SidebarHeader>
        <SidebarContent>
          <UnlocatedTray />
          <div className="py-2">
            <Timeline />
          </div>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  );
}
