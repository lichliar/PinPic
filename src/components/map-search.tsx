"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { useAppStore } from "@/store/app-store";
import type { GeocodeResult } from "@/lib/ai-protocol";
import { cn } from "@/lib/utils";

type Status = "idle" | "loading" | "done" | "error";

/**
 * 按结果粒度估算缩放级别。GeocodeResult 没有 boundingbox，
 * Photon 的 type 大致是 house/street/locality/district/city/county/state/country。
 */
function zoomForResult(r: GeocodeResult): number {
  switch (r.type) {
    case "country":
      return 4;
    case "state":
      return 6;
    case "county":
      return 9;
    case "city":
      return 10;
    case "town":
    case "village":
      return 12;
    case "district":
    case "locality":
      return 13;
    case "street":
      return 14;
    default:
      return 15;
  }
}

/** 地图左上角地址搜索：走 /api/geocode（服务端 Photon/Nominatim 限速缓存），选中结果飞行跳转 */
export function MapSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const requestFlyTo = useAppStore((s) => s.requestFlyTo);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // 卸载时清掉未发的防抖定时器和进行中的请求
  useEffect(() => {
    return () => {
      clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  // 防抖查询：输入停顿 400ms 后发请求，新请求取消旧请求
  function handleChange(value: string) {
    setQuery(value);
    clearTimeout(timerRef.current);
    const q = value.trim();
    if (q.length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setStatus("idle");
      setOpen(false);
      return;
    }
    setStatus("loading");
    timerRef.current = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { results: GeocodeResult[] };
        setResults(data.results);
        setStatus("done");
        setActiveIndex(data.results.length > 0 ? 0 : -1);
        setOpen(true);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setResults([]);
        setStatus("error");
        setOpen(true);
      }
    }, 400);
  }

  function jump(r: GeocodeResult) {
    requestFlyTo([r.lng, r.lat], zoomForResult(r));
    setQuery(r.displayName.split(",")[0]);
    setOpen(false);
  }

  function clear() {
    setQuery("");
    setResults([]);
    setStatus("idle");
    setOpen(false);
  }

  return (
    <div className="absolute top-3 left-3 z-10 w-72">
      <div className="relative">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          placeholder="搜索地点…"
          aria-label="搜索地点"
          className="border-border bg-background/90 h-9 w-full rounded-lg border pr-8 pl-8 text-sm shadow-sm backdrop-blur outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => {
            if (results.length > 0 || status === "error") setOpen(true);
          }}
          // 延迟收起，让结果项的 onMouseDown 先触发
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // 阻止冒泡到全局 Esc（取消工具/编辑态），搜索框自己消化
              e.stopPropagation();
              if (open) setOpen(false);
              else clear();
              return;
            }
            if (!open || results.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => (i - 1 + results.length) % results.length);
            } else if (e.key === "Enter" && activeIndex >= 0) {
              e.preventDefault();
              jump(results[activeIndex]);
            }
          }}
        />
        {status === "loading" ? (
          <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />
        ) : (
          query && (
            <button
              type="button"
              aria-label="清空搜索"
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5"
              onClick={clear}
            >
              <X className="size-4" />
            </button>
          )
        )}
      </div>

      {open && (
        <div className="border-border bg-background/90 mt-1 overflow-hidden rounded-lg border shadow-sm backdrop-blur">
          {status === "error" ? (
            <p className="text-muted-foreground px-3 py-2 text-sm">
              搜索失败，请稍后再试
            </p>
          ) : results.length === 0 && status === "done" ? (
            <p className="text-muted-foreground px-3 py-2 text-sm">无结果</p>
          ) : (
            results.map((r, i) => {
              const [name, ...rest] = r.displayName.split(",");
              return (
                <button
                  key={`${r.lng},${r.lat},${i}`}
                  type="button"
                  // onMouseDown 先于输入框 blur，保证点击能命中
                  onMouseDown={(e) => {
                    e.preventDefault();
                    jump(r);
                  }}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={cn(
                    "flex w-full items-start gap-2 px-3 py-2 text-left",
                    i === activeIndex && "bg-accent",
                  )}
                >
                  <MapPin className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{name}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {rest.join(",").trim()}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
