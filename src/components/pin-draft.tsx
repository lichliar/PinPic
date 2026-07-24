"use client";

import { MapMarker, MarkerContent, MapPopup } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/app-store";
import { createManualPin } from "@/lib/pins";

/** 添加图钉模式：点击地图后的草稿标记 + 确认弹窗（渲染在 <Map> 内） */
export function PinDraft() {
  const draft = useAppStore((s) => s.draftPinLngLat);
  const setDraftPinLngLat = useAppStore((s) => s.setDraftPinLngLat);
  const setAddingPin = useAppStore((s) => s.setAddingPin);
  const selectPin = useAppStore((s) => s.selectPin);

  if (!draft) return null;

  async function confirm() {
    const pin = await createManualPin(draft!.lng, draft!.lat);
    selectPin(pin.id);
    setDraftPinLngLat(null);
    setAddingPin(false);
  }

  return (
    <>
      <MapMarker longitude={draft.lng} latitude={draft.lat}>
        <MarkerContent>
          <span className="relative flex size-5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />
            <span className="relative inline-flex size-5 rounded-full border-2 border-background bg-primary shadow" />
          </span>
        </MarkerContent>
      </MapMarker>
      <MapPopup
        longitude={draft.lng}
        latitude={draft.lat}
        closeButton
        onClose={() => setDraftPinLngLat(null)}
        offset={18}
      >
        <div className="w-44 rounded-lg border bg-popover p-3 shadow-md">
          <p className="text-sm font-medium">在此创建图钉？</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={confirm}>
              创建
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraftPinLngLat(null)}>
              取消
            </Button>
          </div>
        </div>
      </MapPopup>
    </>
  );
}
