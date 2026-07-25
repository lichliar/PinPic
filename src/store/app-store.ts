import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { BasemapId } from "@/lib/basemaps";

export interface FlyToRequest {
  center: [number, number];
  zoom?: number;
  /** 自增序号，保证重复点击同一目标也能触发飞行 */
  seq: number;
}

/** 地图标注工具：标记点 / 画路线 / 画线 / 画区域 */
export type DrawTool = "note" | "route" | "drawLine" | "drawPolygon";

/** 端点编辑中的已有标注（双击进入，Esc/点击空白退出） */
export interface EditingMark {
  type: "route" | "drawing";
  id: string;
}

interface AppState {
  selectedPinId: string | null;
  lightboxPhotoId: string | null;
  activeAlbumId: string | "all";
  /** 添加图钉模式（十字光标） */
  addingPin: boolean;
  /** 已点击、等待确认的草稿图钉位置 */
  draftPinLngLat: { lng: number; lat: number } | null;
  /** 待定位照片放置模式：下一次地图点击落位这张照片 */
  placingPhotoId: string | null;
  /** 当前激活的标注工具（与 addingPin/placingPhotoId 互斥） */
  activeTool: DrawTool | null;
  /** 路线/绘制进行中的途经点 */
  draftCoords: [number, number][];
  /** 新建后待编辑的标记点 id（自动弹出编辑） */
  editingNoteId: string | null;
  /** 端点编辑中的已有路线/绘制（与取点/建钉/放置互斥） */
  editingMark: EditingMark | null;
  flyTo: FlyToRequest | null;
  /** 导出截图对话框 */
  exportDialogOpen: boolean;
  /** 当前底图（持久化的 UI 状态） */
  basemap: BasemapId;
  /** 标注显示开关（持久化）：路线途经点序号 */
  showRouteOrder: boolean;
  /** 标注显示开关（持久化）：路线长度标签 */
  showRouteLength: boolean;
  /** 标注显示开关（持久化）：区域面积标签 */
  showPolygonArea: boolean;

  selectPin: (id: string | null) => void;
  openLightbox: (photoId: string | null) => void;
  setActiveAlbum: (id: string | "all") => void;
  setAddingPin: (adding: boolean) => void;
  setDraftPinLngLat: (v: { lng: number; lat: number } | null) => void;
  setPlacingPhotoId: (id: string | null) => void;
  setActiveTool: (tool: DrawTool | null) => void;
  pushDraftCoord: (coord: [number, number]) => void;
  popDraftCoord: () => void;
  setEditingNoteId: (id: string | null) => void;
  setEditingMark: (v: EditingMark | null) => void;
  requestFlyTo: (center: [number, number], zoom?: number) => void;
  setExportDialogOpen: (open: boolean) => void;
  setBasemap: (id: BasemapId) => void;
  setShowRouteOrder: (v: boolean) => void;
  setShowRouteLength: (v: boolean) => void;
  setShowPolygonArea: (v: boolean) => void;
}

let flyToSeq = 0;

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      selectedPinId: null,
      lightboxPhotoId: null,
      activeAlbumId: "all",
      addingPin: false,
      draftPinLngLat: null,
      placingPhotoId: null,
      activeTool: null,
      draftCoords: [],
      editingNoteId: null,
      editingMark: null,
      flyTo: null,
      exportDialogOpen: false,
      basemap: "carto",
      showRouteOrder: true,
      showRouteLength: true,
      showPolygonArea: true,

      selectPin: (id) => set({ selectedPinId: id }),
      openLightbox: (photoId) => set({ lightboxPhotoId: photoId }),
      setActiveAlbum: (id) => set({ activeAlbumId: id }),
      setAddingPin: (adding) =>
        set(
          adding
            ? {
                addingPin: true,
                placingPhotoId: null,
                activeTool: null,
                draftCoords: [],
                editingMark: null,
              }
            : { addingPin: false, draftPinLngLat: null },
        ),
      setDraftPinLngLat: (v) => set({ draftPinLngLat: v }),
      setPlacingPhotoId: (id) =>
        set(
          id
            ? {
                placingPhotoId: id,
                addingPin: false,
                draftPinLngLat: null,
                activeTool: null,
                draftCoords: [],
                editingMark: null,
              }
            : { placingPhotoId: null },
        ),
      setActiveTool: (tool) =>
        set(
          tool
            ? {
                activeTool: tool,
                draftCoords: [],
                addingPin: false,
                draftPinLngLat: null,
                placingPhotoId: null,
                editingMark: null,
              }
            : { activeTool: null, draftCoords: [] },
        ),
      pushDraftCoord: (coord) =>
        set((s) => ({ draftCoords: [...s.draftCoords, coord] })),
      popDraftCoord: () =>
        set((s) => ({ draftCoords: s.draftCoords.slice(0, -1) })),
      setEditingNoteId: (id) => set({ editingNoteId: id }),
      setEditingMark: (v) =>
        set(
          v
            ? {
                editingMark: v,
                activeTool: null,
                draftCoords: [],
                addingPin: false,
                draftPinLngLat: null,
                placingPhotoId: null,
                selectedPinId: null,
              }
            : { editingMark: null },
        ),
      requestFlyTo: (center, zoom) =>
        set({ flyTo: { center, zoom, seq: ++flyToSeq } }),
      setExportDialogOpen: (open) => set({ exportDialogOpen: open }),
      setBasemap: (id) => set({ basemap: id }),
      setShowRouteOrder: (v) => set({ showRouteOrder: v }),
      setShowRouteLength: (v) => set({ showRouteLength: v }),
      setShowPolygonArea: (v) => set({ showPolygonArea: v }),
    }),
    {
      name: "pinpic-ui",
      // 只持久化底图选择与标注显示开关，其余都是会话内的临时 UI 状态
      partialize: (s) => ({
        basemap: s.basemap,
        showRouteOrder: s.showRouteOrder,
        showRouteLength: s.showRouteLength,
        showPolygonArea: s.showPolygonArea,
      }),
    },
  ),
);
