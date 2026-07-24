import { create } from "zustand";

export interface FlyToRequest {
  center: [number, number];
  zoom?: number;
  /** 自增序号，保证重复点击同一目标也能触发飞行 */
  seq: number;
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
  flyTo: FlyToRequest | null;

  selectPin: (id: string | null) => void;
  openLightbox: (photoId: string | null) => void;
  setActiveAlbum: (id: string | "all") => void;
  setAddingPin: (adding: boolean) => void;
  setDraftPinLngLat: (v: { lng: number; lat: number } | null) => void;
  setPlacingPhotoId: (id: string | null) => void;
  requestFlyTo: (center: [number, number], zoom?: number) => void;
}

let flyToSeq = 0;

export const useAppStore = create<AppState>((set) => ({
  selectedPinId: null,
  lightboxPhotoId: null,
  activeAlbumId: "all",
  addingPin: false,
  draftPinLngLat: null,
  placingPhotoId: null,
  flyTo: null,

  selectPin: (id) => set({ selectedPinId: id }),
  openLightbox: (photoId) => set({ lightboxPhotoId: photoId }),
  setActiveAlbum: (id) => set({ activeAlbumId: id }),
  setAddingPin: (adding) =>
    set(adding ? { addingPin: true, placingPhotoId: null } : { addingPin: false, draftPinLngLat: null }),
  setDraftPinLngLat: (v) => set({ draftPinLngLat: v }),
  setPlacingPhotoId: (id) =>
    set(id ? { placingPhotoId: id, addingPin: false, draftPinLngLat: null } : { placingPhotoId: null }),
  requestFlyTo: (center, zoom) =>
    set({ flyTo: { center, zoom, seq: ++flyToSeq } }),
}));
