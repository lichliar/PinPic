"use client";

import { useEffect } from "react";
import type { MapMouseEvent } from "maplibre-gl";
import { useMap } from "@/components/ui/map";
import { useAppStore } from "@/store/app-store";
import { placePhotoOnMap } from "@/lib/pins";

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

/** 渲染在 <Map> 内：处理地图点击（建钉 / 放置待定位照片 / 取消选中）和托盘拖放 */
export function MapClickHandler() {
  const { map } = useMap();

  useEffect(() => {
    if (!map) return;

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
      if (s.selectedPinId) {
        s.selectPin(null);
      }
    }

    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [map]);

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
