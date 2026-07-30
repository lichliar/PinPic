import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { BasemapId } from "@/lib/basemaps";
import type { RouteMode } from "@/lib/db";
import { UNGROUPED } from "@/lib/clusters";

export interface FlyToRequest {
  center: [number, number];
  zoom?: number;
  /** 自增序号，保证重复点击同一目标也能触发飞行 */
  seq: number;
}

/** 地图标注工具：标记点 / 文字标注 / 画路线 / 画线 / 画区域 */
export type DrawTool = "note" | "text" | "route" | "drawLine" | "drawPolygon";

/** 端点编辑中的已有标注（双击进入，Esc/点击空白退出） */
export interface EditingMark {
  type: "route" | "drawing";
  id: string;
}

interface AppState {
  selectedPinId: string | null;
  lightboxPhotoId: string | null;
  /**
   * 时间线/待定位托盘的相册筛选：UNGROUPED（"ungrouped"）或相册 id。
   * 只驱动侧栏列表，不影响地图；地图显隐由 hiddenGroupIds 控制。
   */
  activeAlbumId: string;
  /** 地图上被隐藏的分组（"ungrouped" 表示未分组照片；会话内状态，不持久化） */
  hiddenGroupIds: Set<string>;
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
  /** 批量选择模式：时间线/待定位托盘多选照片以批量分组 */
  selecting: boolean;
  /** 已选中的照片 id 集合（会话内状态，不持久化） */
  selectedPhotoIds: Set<string>;
  flyTo: FlyToRequest | null;
  /** 导出截图对话框 */
  exportDialogOpen: boolean;
  /** 地图上当前打开的图钉 popup（会话内状态；导出截图时把 popup 内容画进图里） */
  openPopupPinIds: string[];
  /** 请求打开照片文件选择框（自增序号，与 flyTo 同模式）；上传目标 = 当前选中图钉 */
  uploadRequestSeq: number;
  /** 当前底图（持久化的 UI 状态） */
  basemap: BasemapId;
  /** 标注显示开关（持久化）：路线途经点序号 */
  showRouteOrder: boolean;
  /** 标注显示开关（持久化）：路线长度标签 */
  showRouteLength: boolean;
  /** 标注显示开关（持久化）：区域面积标签 */
  showPolygonArea: boolean;
  /** 画路线的方式（持久化）：straight=手绘直线，其余为路网规划出行方式 */
  routeMode: "straight" | RouteMode;

  selectPin: (id: string | null) => void;
  openLightbox: (photoId: string | null) => void;
  setActiveAlbum: (id: string) => void;
  toggleGroupHidden: (id: string) => void;
  setAddingPin: (adding: boolean) => void;
  setDraftPinLngLat: (v: { lng: number; lat: number } | null) => void;
  setPlacingPhotoId: (id: string | null) => void;
  setActiveTool: (tool: DrawTool | null) => void;
  pushDraftCoord: (coord: [number, number]) => void;
  popDraftCoord: () => void;
  setEditingNoteId: (id: string | null) => void;
  setEditingMark: (v: EditingMark | null) => void;
  setSelecting: (on: boolean) => void;
  togglePhotoSelected: (id: string) => void;
  /** 把一组照片并入选择（全选当前筛选 / Shift 连选） */
  selectPhotos: (ids: string[]) => void;
  clearSelection: () => void;
  requestFlyTo: (center: [number, number], zoom?: number) => void;
  setExportDialogOpen: (open: boolean) => void;
  /** 记录某个图钉 popup 的开关（地图库允许同时开多个 popup） */
  setPopupOpen: (pinId: string, open: boolean) => void;
  /** 请求打开照片文件选择框（app-shell 监听序号变化后点击隐藏 input） */
  requestPhotoUpload: () => void;
  setBasemap: (id: BasemapId) => void;
  setShowRouteOrder: (v: boolean) => void;
  setShowRouteLength: (v: boolean) => void;
  setShowPolygonArea: (v: boolean) => void;
  setRouteMode: (v: "straight" | RouteMode) => void;
}

let flyToSeq = 0;

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      selectedPinId: null,
      lightboxPhotoId: null,
      activeAlbumId: UNGROUPED,
      hiddenGroupIds: new Set<string>(),
      addingPin: false,
      draftPinLngLat: null,
      placingPhotoId: null,
      activeTool: null,
      draftCoords: [],
      editingNoteId: null,
      editingMark: null,
      selecting: false,
      selectedPhotoIds: new Set<string>(),
      flyTo: null,
      exportDialogOpen: false,
      openPopupPinIds: [],
      uploadRequestSeq: 0,
      basemap: "carto",
      showRouteOrder: true,
      showRouteLength: true,
      showPolygonArea: true,
      routeMode: "straight",

      selectPin: (id) => set({ selectedPinId: id }),
      openLightbox: (photoId) => set({ lightboxPhotoId: photoId }),
      setActiveAlbum: (id) => set({ activeAlbumId: id }),
      toggleGroupHidden: (id) =>
        set((s) => {
          const next = new Set(s.hiddenGroupIds);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return { hiddenGroupIds: next };
        }),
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
      setSelecting: (on) =>
        set(on ? { selecting: true } : { selecting: false, selectedPhotoIds: new Set<string>() }),
      togglePhotoSelected: (id) =>
        set((s) => {
          const next = new Set(s.selectedPhotoIds);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return { selectedPhotoIds: next };
        }),
      selectPhotos: (ids) =>
        set((s) => ({ selectedPhotoIds: new Set([...s.selectedPhotoIds, ...ids]) })),
      clearSelection: () => set({ selectedPhotoIds: new Set<string>() }),
      requestFlyTo: (center, zoom) =>
        set({ flyTo: { center, zoom, seq: ++flyToSeq } }),
      setExportDialogOpen: (open) => set({ exportDialogOpen: open }),
      setPopupOpen: (pinId, open) =>
        set((s) => ({
          openPopupPinIds: open
            ? s.openPopupPinIds.includes(pinId)
              ? s.openPopupPinIds
              : [...s.openPopupPinIds, pinId]
            : s.openPopupPinIds.filter((id) => id !== pinId),
        })),
      requestPhotoUpload: () =>
        set((s) => ({ uploadRequestSeq: s.uploadRequestSeq + 1 })),
      setBasemap: (id) => set({ basemap: id }),
      setShowRouteOrder: (v) => set({ showRouteOrder: v }),
      setShowRouteLength: (v) => set({ showRouteLength: v }),
      setShowPolygonArea: (v) => set({ showPolygonArea: v }),
      setRouteMode: (v) => set({ routeMode: v }),
    }),
    {
      name: "pinpic-ui",
      // 只持久化底图选择、标注显示开关与画路线方式，其余都是会话内的临时 UI 状态
      partialize: (s) => ({
        basemap: s.basemap,
        showRouteOrder: s.showRouteOrder,
        showRouteLength: s.showRouteLength,
        showPolygonArea: s.showPolygonArea,
        routeMode: s.routeMode,
      }),
    },
  ),
);
