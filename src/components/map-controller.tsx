"use client";

import { useEffect } from "react";
import type { Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import { useMap } from "@/components/ui/map";
import { useAppStore, type EditingMark } from "@/store/app-store";
import { placePhotoOnMap } from "@/lib/pins";
import { createNoteAt, finishDraft } from "@/lib/marks";

/** 双击命中的可编辑标注：路线按图层 id 解析，绘制按 feature 属性 id */
function findEditableMark(
  map: MapLibreMap,
  point: [number, number],
): EditingMark | null {
  for (const f of map.queryRenderedFeatures(point)) {
    const layerId = f.layer?.id ?? "";
    if (layerId.startsWith("route-layer-") && layerId !== "route-layer-draft-preview") {
      return { type: "route", id: layerId.slice("route-layer-".length) };
    }
    if (layerId.startsWith("geojson-line-drawings") || layerId.startsWith("geojson-fill-drawings")) {
      const id = (f.properties as { id?: string } | null)?.id;
      if (id) return { type: "drawing", id };
    }
  }
  return null;
}

/** 渲染在 <Map> 内：响应 flyTo 请求，驱动地图飞行 */
export function MapController() {
  const { map } = useMap();
  const flyTo = useAppStore((s) => s.flyTo);

  useEffect(() => {
    if (!map || !flyTo) return;
    map.easeTo({
      center: flyTo.center,
      zoom: flyTo.zoom ?? Math.max(map.getZoom(), 15),
      duration: 800,
    });
  }, [map, flyTo]);

  return null;
}

const PHOTO_DRAG_TYPE = "application/x-pinpic-photo";

/** 渲染在 <Map> 内：处理地图点击（建钉 / 放置待定位照片 / 标注工具取点 / 取消选中）、双击（结束取点 / 端点编辑 / 缩放）和托盘拖放 */
export function MapClickHandler() {
  const { map } = useMap();

  useEffect(() => {
    if (!map) return;
    const m = map;

    function onClick(e: MapMouseEvent) {
      const target = e.originalEvent.target as HTMLElement | null;
      // 点中已有标记时不触发建钉/放置
      if (target?.closest(".maplibregl-marker")) return;

      const s = useAppStore.getState();
      if (s.placingPhotoId) {
        placePhotoOnMap(s.placingPhotoId, e.lngLat);
        s.setPlacingPhotoId(null);
        return;
      }
      if (s.addingPin) {
        s.setDraftPinLngLat({ lng: e.lngLat.lng, lat: e.lngLat.lat });
        return;
      }
      if (s.activeTool === "note" || s.activeTool === "text") {
        createNoteAt(e.lngLat.lng, e.lngLat.lat, s.activeTool === "text" ? "text" : "pin");
        return;
      }
      if (s.activeTool) {
        s.pushDraftCoord([e.lngLat.lng, e.lngLat.lat]);
        return;
      }
      if (s.editingMark) {
        s.setEditingMark(null);
        return;
      }
      if (s.selectedPinId) {
        s.selectPin(null);
      }
    }

    // 双击：取点中结束取点；命中已有路线/绘制进入端点编辑；否则缩放
    function onDblClick(e: MapMouseEvent) {
      const s = useAppStore.getState();
      if (s.activeTool && s.activeTool !== "note" && s.activeTool !== "text") {
        e.preventDefault();
        // 双击附带的重复取点在 finishDraft 内去重
        finishDraft();
        return;
      }
      if (s.activeTool === "note" || s.activeTool === "text") return;
      e.preventDefault();
      const hit = findEditableMark(m, [e.point.x, e.point.y]);
      if (hit) {
        s.setEditingMark(hit);
        return;
      }
      if (s.editingMark) {
        s.setEditingMark(null);
        return;
      }
      // 双击缩放全局禁用（见下），未命中标注时手动补回缩放
      m.easeTo({
        zoom: m.getZoom() + (e.originalEvent.shiftKey ? -1 : 1),
        around: e.lngLat,
        duration: 250,
      });
    }

    map.on("click", onClick);
    map.on("dblclick", onDblClick);
    return () => {
      m.off("click", onClick);
      m.off("dblclick", onDblClick);
    };
  }, [map]);

  // 双击缩放全局禁用：双击统一由 onDblClick 处理（结束取点 / 进入端点编辑 / 手动缩放）
  useEffect(() => {
    if (!map) return;
    map.doubleClickZoom.disable();
  }, [map]);

  // Esc 取消当前工具 / 退出端点编辑
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      const s = useAppStore.getState();
      if (s.activeTool) s.setActiveTool(null);
      if (s.editingMark) s.setEditingMark(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 从待定位托盘直接拖照片到地图上
  useEffect(() => {
    if (!map) return;
    const m = map;
    const el = m.getContainer();

    function onDragOver(e: DragEvent) {
      if (e.dataTransfer?.types.includes(PHOTO_DRAG_TYPE)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    }
    function onDrop(e: DragEvent) {
      const photoId = e.dataTransfer?.getData(PHOTO_DRAG_TYPE);
      if (!photoId) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const lngLat = m.unproject([
        e.clientX - rect.left,
        e.clientY - rect.top,
      ]);
      placePhotoOnMap(photoId, lngLat);
    }

    el.addEventListener("dragover", onDragOver);
    el.addEventListener("drop", onDrop);
    return () => {
      el.removeEventListener("dragover", onDragOver);
      el.removeEventListener("drop", onDrop);
    };
  }, [map]);

  return null;
}

export { PHOTO_DRAG_TYPE };
