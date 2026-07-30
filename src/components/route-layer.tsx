"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type TravelRoute } from "@/lib/db";
import { MapMarker, MarkerContent, MapPopup, MapRoute } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { ColorDots } from "@/components/note-markers";
import { formatLength, pathLengthMeters, pathMidpoint } from "@/lib/geo";
import { rerouteStoredRoute } from "@/lib/routing";
import { useAppStore } from "@/store/app-store";

const MODE_LABELS = { driving: "驾车", walking: "步行", cycling: "骑行" } as const;

/** 连线/长度用的实际路径：路网规划结果优先，手绘直线退回途经点 */
function routePath(route: TravelRoute): [number, number][] {
  return route.path ?? route.waypoints;
}

function RouteEditor({
  route,
  onClose,
}: {
  route: TravelRoute;
  onClose: () => void;
}) {
  return (
    <div className="w-52">
      <input
        value={route.name}
        aria-label="路线名称"
        className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(e) => db.routes.update(route.id, { name: e.target.value })}
      />
      <p className="mt-1.5 text-xs text-muted-foreground">
        {route.mode ? `${MODE_LABELS[route.mode]} · ` : ""}
        {route.waypoints.length} 个途经点
      </p>
      <div className="mt-2 flex items-center justify-between">
        <ColorDots
          value={route.color}
          onChange={(color) => db.routes.update(route.id, { color })}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="删除路线"
          onClick={async () => {
            await db.routes.delete(route.id);
            onClose();
          }}
        >
          <Trash2 className="text-destructive" />
        </Button>
      </div>
    </div>
  );
}

/** 路线图层：彩色连线 + 途经点，点击连线弹出编辑，双击连线进入端点编辑 */
export function RouteLayer() {
  const routes = useLiveQuery(() => db.routes.toArray(), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const showRouteOrder = useAppStore((s) => s.showRouteOrder);
  const showRouteLength = useAppStore((s) => s.showRouteLength);
  const editingMark = useAppStore((s) => s.editingMark);

  // 进入端点编辑时关掉编辑弹窗，避免与拖拽把手叠在一起
  // （setTimeout 让 setState 落在 effect 之外，满足 react-hooks 规则）
  useEffect(() => {
    if (!editingMark) return;
    const t = setTimeout(() => setOpenId(null), 0);
    return () => clearTimeout(t);
  }, [editingMark]);

  if (!routes) return null;
  const openRoute = openId ? routes.find((r) => r.id === openId) : undefined;
  const editingRoute =
    editingMark?.type === "route"
      ? routes.find((r) => r.id === editingMark.id)
      : undefined;

  return (
    <>
      {routes.map((route) => (
        <MapRoute
          key={route.id}
          id={route.id}
          coordinates={routePath(route)}
          color={route.color}
          width={3}
          onClick={() => setOpenId(route.id)}
        />
      ))}

      {/* 途经点小圆点（序号按开关显示，样式与导出图一致） */}
      {routes.flatMap((route) =>
        route.waypoints.map(([lng, lat], i) => (
          <MapMarker key={`${route.id}-${i}`} longitude={lng} latitude={lat}>
            <MarkerContent className="pointer-events-none">
              <div className="flex items-start">
                <div
                  className="size-2 shrink-0 rounded-full border border-background shadow"
                  style={{ backgroundColor: route.color }}
                />
                {showRouteOrder && (
                  <span
                    className="-mt-1.5 ml-0.5 text-[10px] leading-none font-bold [text-shadow:0_0_2px_var(--background),0_0_3px_var(--background)]"
                    style={{ color: route.color }}
                  >
                    {i + 1}
                  </span>
                )}
              </div>
            </MarkerContent>
          </MapMarker>
        )),
      )}

      {/* 路线长度标签：路径中点处的 pill，按开关显示 */}
      {showRouteLength &&
        routes
          .filter((route) => routePath(route).length >= 2)
          .map((route) => {
            const [lng, lat] = pathMidpoint(routePath(route));
            return (
              <MapMarker key={`${route.id}-len`} longitude={lng} latitude={lat}>
                <MarkerContent className="pointer-events-none">
                  <div
                    className="rounded border bg-background/90 px-1 py-px text-[10px] font-semibold whitespace-nowrap shadow-sm"
                    style={{ color: route.color }}
                  >
                    {formatLength(pathLengthMeters(routePath(route)))}
                  </div>
                </MarkerContent>
              </MapMarker>
            );
          })}

      {/* 端点编辑把手：拖拽实时写回 DB */}
      {editingRoute &&
        editingRoute.waypoints.map(([lng, lat], i) => (
          <MapMarker
            key={`edit-${i}`}
            longitude={lng}
            latitude={lat}
            draggable
            onDrag={(p) => {
              const next = editingRoute.waypoints.slice();
              next[i] = [p.lng, p.lat];
              db.routes.update(editingRoute.id, { waypoints: next });
            }}
            // 路网规划的路线拖动端点后重新规划；失败在内部退回直线
            onDragEnd={() => rerouteStoredRoute(editingRoute.id)}
          >
            <MarkerContent>
              <div
                className="size-3 cursor-grab rounded-full border-2 border-background shadow-md active:cursor-grabbing"
                style={{ backgroundColor: editingRoute.color }}
              />
            </MarkerContent>
          </MapMarker>
        ))}

      {openRoute && (
        <MapPopup
          longitude={openRoute.waypoints[0][0]}
          latitude={openRoute.waypoints[0][1]}
          closeButton
          closeOnClick={false}
          focusAfterOpen={false}
          onClose={() => setOpenId(null)}
        >
          <RouteEditor route={openRoute} onClose={() => setOpenId(null)} />
        </MapPopup>
      )}
    </>
  );
}
