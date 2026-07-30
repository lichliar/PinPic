"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Map, MapControls, type MapRef } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiChatPanel } from "@/components/ai-chat-panel";
import { PhotoMarkers } from "@/components/photo-markers";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { PinDraft } from "@/components/pin-draft";
import { MapClickHandler, MapController } from "@/components/map-controller";
import { MapSearch } from "@/components/map-search";
import { Timeline } from "@/components/sidebar/timeline";
import { UnlocatedTray } from "@/components/sidebar/unlocated-tray";
import { AlbumFilter } from "@/components/sidebar/album-filter";
import { SelectionBar } from "@/components/sidebar/selection-bar";
import { WorkspaceSwitcher } from "@/components/sidebar/workspace-switcher";
import { TopToolbar } from "@/components/top-toolbar";
import { NoteMarkers } from "@/components/note-markers";
import { RouteLayer } from "@/components/route-layer";
import { DraftOverlay, DrawingLayer } from "@/components/drawing-layer";
import { ExportDialog } from "@/components/export-dialog";
import { ingestFiles } from "@/lib/photo-ingest";
import { finishDraft, MIN_POINTS } from "@/lib/marks";
import { basemapStyles } from "@/lib/basemaps";
import { isDirty } from "@/lib/dirty";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

/** 画路线提示条里的连线方式选项；值即 store 的 routeMode */
const ROUTE_MODE_OPTIONS = [
  { value: "straight", label: "直线" },
  { value: "driving", label: "驾车" },
  { value: "walking", label: "步行" },
  { value: "cycling", label: "骑行" },
] as const;

export default function AppShell() {
  const inputRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<MapRef>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const addingPin = useAppStore((s) => s.addingPin);
  const placingPhotoId = useAppStore((s) => s.placingPhotoId);
  const activeTool = useAppStore((s) => s.activeTool);
  const draftCoords = useAppStore((s) => s.draftCoords);
  const popDraftCoord = useAppStore((s) => s.popDraftCoord);
  const basemap = useAppStore((s) => s.basemap);
  const routeMode = useAppStore((s) => s.routeMode);
  const setRouteMode = useAppStore((s) => s.setRouteMode);
  const selecting = useAppStore((s) => s.selecting);
  const setSelecting = useAppStore((s) => s.setSelecting);
  const uploadRequestSeq = useAppStore((s) => s.uploadRequestSeq);

  // 图钉 popup 里的「上传照片」按钮通过 store 序号请求打开文件选择框
  useEffect(() => {
    if (uploadRequestSeq > 0) inputRef.current?.click();
  }, [uploadRequestSeq]);

  // 切到 3D 底图时倾斜视角显示 3D 建筑，切走时恢复平视（参考 mapcn 文档示例）
  useEffect(() => {
    mapRef.current?.easeTo({
      pitch: basemap === "osm3d" ? 60 : 0,
      duration: 500,
    });
  }, [basemap]);

  // 放置/取点模式的提示条文案
  const toolHint = addingPin
    ? "点击地图任意位置创建图钉"
    : placingPhotoId
      ? "点击地图放置这张照片"
      : activeTool === "note"
        ? "点击地图放置标记"
        : activeTool === "text"
          ? "点击地图放置文字"
          : activeTool === "route"
          ? "点击地图添加途经点，双击或点「完成」结束"
          : activeTool === "drawLine"
            ? "点击地图取点画线，双击或点「完成」结束"
            : activeTool === "drawPolygon"
              ? "点击地图取点画区域，双击或点「完成」结束"
              : null;
  // note/text 是单击创建，其余工具需要取点
  const pickingPoints =
    activeTool && activeTool !== "note" && activeTool !== "text";
  const minPoints = pickingPoints ? MIN_POINTS[activeTool] : 0;

  const cancelMode = useCallback(() => {
    const s = useAppStore.getState();
    if (s.activeTool) s.setActiveTool(null);
    else if (s.addingPin) s.setAddingPin(false);
    else if (s.placingPhotoId) s.setPlacingPhotoId(null);
  }, []);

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

  // 有未保存更改时，关闭/刷新页面给出浏览器原生提示（beforeunload 无法执行异步导出，
  // 只能警告；应用内的离开路径由项目切换器的保存对话框处理）
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (isDirty()) e.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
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
            (addingPin || placingPhotoId || activeTool) &&
              "[&_.maplibregl-canvas]:cursor-crosshair!",
          )}
        >
          <Map
            ref={mapRef}
            className="h-full w-full"
            center={[108, 34]}
            zoom={3}
            styles={basemapStyles(basemap)}
          >
            <MapControls position="bottom-right" showZoom showCompass />
            <MapController />
            <MapClickHandler />
            <PhotoMarkers />
            <PinDraft />
            <NoteMarkers />
            <RouteLayer />
            <DrawingLayer />
            <DraftOverlay />
            <ExportDialog />
          </Map>

          {/* 工具栏（底部居中，与顶部提示条错开） */}
          <TopToolbar onUpload={() => inputRef.current?.click()} />

          {/* 地址搜索（左上角） */}
          <MapSearch />

          {/* 放置/取点模式提示条 */}
          {toolHint && (
            <div className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-background/90 px-4 py-1.5 text-sm shadow-sm backdrop-blur">
              {toolHint}
              {/* 画路线时选择连线方式：直线手绘或按路网规划 */}
              {activeTool === "route" &&
                ROUTE_MODE_OPTIONS.map(({ value, label }) => (
                  <Button
                    key={value}
                    variant={routeMode === value ? "secondary" : "ghost"}
                    size="xs"
                    onClick={() => setRouteMode(value)}
                  >
                    {label}
                  </Button>
                ))}
              {pickingPoints && (
                <>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={draftCoords.length === 0}
                    onClick={popDraftCoord}
                  >
                    撤销点
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={draftCoords.length < minPoints}
                    onClick={() => finishDraft()}
                  >
                    完成
                  </Button>
                </>
              )}
              <Button variant="ghost" size="xs" onClick={cancelMode}>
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

          {/* 上传进度（工具栏在底部居中，进度条放它上方） */}
          {progress && (
            <div className="absolute bottom-16 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-background/90 px-4 py-2 text-sm shadow-sm backdrop-blur">
              正在处理 {progress.done} / {progress.total} 张照片…
            </div>
          )}
        </div>

        <PhotoLightbox />
      </SidebarInset>

      <Sidebar side="right">
        <Tabs defaultValue="timeline" className="min-h-0 flex-1 gap-0">
          <SidebarHeader className="border-b px-3 py-2.5">
            <WorkspaceSwitcher />
            <TabsList className="w-full">
              <TabsTrigger value="timeline" className="flex-1">
                时间线
              </TabsTrigger>
              <TabsTrigger value="ai" className="flex-1">
                AI 助手
              </TabsTrigger>
            </TabsList>
          </SidebarHeader>
          {/* keepMounted：切页签不卸载，保留聊天内容/时间线滚动位置 */}
          <TabsContent
            value="timeline"
            keepMounted
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex flex-col gap-2 border-b px-3 py-2.5">
              <span className="flex items-center justify-between">
                <span className="text-sm font-semibold">照片时间线</span>
                <Button
                  variant={selecting ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setSelecting(!selecting)}
                >
                  {selecting ? "取消选择" : "选择"}
                </Button>
              </span>
              <AlbumFilter />
            </div>
            <SidebarContent>
              <UnlocatedTray />
              <div className="py-2">
                <Timeline />
              </div>
            </SidebarContent>
          </TabsContent>
          <TabsContent
            value="ai"
            keepMounted
            className="flex min-h-0 flex-1 flex-col"
          >
            <AiChatPanel />
          </TabsContent>
        </Tabs>
        <SelectionBar />
      </Sidebar>
    </SidebarProvider>
  );
}
