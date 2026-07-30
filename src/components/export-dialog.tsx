"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useMap } from "@/components/ui/map";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { renderViewportToCanvas } from "@/lib/export-map";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

const RATIOS = [1, 2, 3] as const;

function timestampFilename() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `pinpic-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

/** 导出当前视口为 PNG：预览直接挂载渲染出的 canvas（不建 object URL），下载时才 toBlob */
export function ExportDialog() {
  const { map } = useMap();
  const open = useAppStore((s) => s.exportDialogOpen);
  const setOpen = useAppStore((s) => s.setExportDialogOpen);
  // 取点/建钉/放置模式的草稿会被 getStyle() 烘进图里，这些状态下禁止渲染
  const modeBusy = useAppStore(
    (s) => !!(s.activeTool || s.addingPin || s.placingPhotoId || s.draftPinLngLat),
  );

  const [ratio, setRatio] = useState<number>(2);
  const [rendering, setRendering] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<{ canvas: HTMLCanvasElement } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  // 单调递增序号：串行化渲染，旧请求完成后发现序号过期直接丢弃
  const renderSeq = useRef(0);

  const render = useCallback(
    async (r: number) => {
      if (!map) return;
      const seq = ++renderSeq.current;
      setRendering(true);
      setStatus(null);
      try {
        const state = useAppStore.getState();
        const res = await renderViewportToCanvas(map, {
          ratio: r,
          hiddenGroupIds: state.hiddenGroupIds,
          showRouteOrder: state.showRouteOrder,
          showRouteLength: state.showRouteLength,
          showPolygonArea: state.showPolygonArea,
          openPopupPinIds: state.openPopupPinIds,
        });
        if (seq !== renderSeq.current) return; // 已有更新的请求，丢弃
        res.canvas.className = "max-w-full h-auto rounded-md";
        setResult(res);
        setStatus(
          [
            res.partial ? "部分瓦片未加载完成，底图可能不完整" : null,
            res.downgraded ? `输出尺寸超限，已降为 ${res.ratio}x` : null,
            `${res.canvas.width} × ${res.canvas.height}`,
          ]
            .filter(Boolean)
            .join(" · "),
        );
      } catch (err) {
        if (seq !== renderSeq.current) return;
        setResult(null);
        setStatus(err instanceof Error ? err.message : "导出失败");
      } finally {
        if (seq === renderSeq.current) setRendering(false);
      }
    },
    [map],
  );

  // 打开对话框时按当前倍率渲染（setTimeout 让 setState 落在 effect 之外，
  // 满足 react-hooks 不允许 effect 内同步 setState 的规则）
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => render(ratio), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 关闭时作废旧请求并清空预览（事件处理器里 setState 是允许的）
  const handleOpenChange = (o: boolean) => {
    setOpen(o);
    if (!o) {
      renderSeq.current++;
      setResult(null);
      setStatus(null);
      setRendering(false);
    }
  };

  // 预览：canvas 元素直接挂进 DOM（样式在 render 里、入 state 前设置）
  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    el.replaceChildren();
    if (result) el.appendChild(result.canvas);
  }, [result]);

  const download = useCallback(() => {
    if (!result) return;
    try {
      result.canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = timestampFilename();
        a.click();
        URL.revokeObjectURL(url);
      }, "image/png");
    } catch {
      setStatus("图片编码失败（画布可能被跨域内容污染）");
    }
  }, [result]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>导出地图截图</DialogTitle>
          <DialogDescription>
            当前视口导出为 PNG，含照片、标记和路线。
          </DialogDescription>
        </DialogHeader>

        {modeBusy ? (
          <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            请先退出取点/建钉模式再导出（草稿会被画进图里）
          </p>
        ) : (
          <>
            <div
              ref={previewRef}
              className="flex min-h-40 items-center justify-center overflow-hidden rounded-md border bg-muted"
            >
              {!result && (
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  正在渲染…
                </span>
              )}
            </div>
            {status && (
              <p className="text-xs text-muted-foreground">{status}</p>
            )}
          </>
        )}

        <DialogFooter className="items-center justify-between sm:justify-between">
          <div className="flex items-center gap-1">
            {RATIOS.map((r) => (
              <Button
                key={r}
                variant={ratio === r ? "secondary" : "ghost"}
                size="sm"
                disabled={rendering || modeBusy}
                className={cn(ratio === r && "pointer-events-none")}
                onClick={() => {
                  setRatio(r);
                  render(r);
                }}
              >
                {r}x
              </Button>
            ))}
          </div>
          <Button
            disabled={!result || rendering || modeBusy}
            onClick={download}
          >
            <Download />
            下载 PNG
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
