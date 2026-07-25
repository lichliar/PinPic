"use client";

import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Feature, FeatureCollection, LineString, Polygon } from "geojson";
import { db, type Drawing } from "@/lib/db";
import {
  MapGeoJSON,
  MapMarker,
  MarkerContent,
  MapPopup,
  MapRoute,
  useMap,
} from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { ColorDots } from "@/components/note-markers";
import { formatArea, polygonAreaSquareMeters, ringCentroid } from "@/lib/geo";
import { useAppStore } from "@/store/app-store";

type DrawingProps = { id: string; kind: Drawing["kind"]; color: string; name?: string };
type DrawingFeature = Feature<LineString | Polygon, DrawingProps>;

function toFeature(d: Drawing): DrawingFeature {
  return {
    type: "Feature",
    properties: { id: d.id, kind: d.kind, color: d.color, name: d.name },
    geometry:
      d.kind === "polygon"
        ? { type: "Polygon", coordinates: [d.coordinates] }
        : { type: "LineString", coordinates: d.coordinates },
  };
}

/** 线条终点箭头：屏幕朝向用投影坐标计算，跟随地图旋转/俯仰 */
function LineArrowMarker({ drawing }: { drawing: Drawing }) {
  const { map } = useMap();
  const [angle, setAngle] = useState(0);
  const n = drawing.coordinates.length;
  const a = drawing.coordinates[n - 2];
  const b = drawing.coordinates[n - 1];

  useEffect(() => {
    if (!map) return;
    const update = () => {
      const pa = map.project(a);
      const pb = map.project(b);
      setAngle((Math.atan2(pb.x - pa.x, -(pb.y - pa.y)) * 180) / Math.PI);
    };
    update();
    map.on("move", update);
    return () => {
      map.off("move", update);
    };
  }, [map, a, b]);

  return (
    <MapMarker longitude={b[0]} latitude={b[1]}>
      <MarkerContent className="pointer-events-none">
        <div
          className="size-0 drop-shadow"
          style={{
            transform: `rotate(${angle}deg)`,
            borderLeft: "5px solid transparent",
            borderRight: "5px solid transparent",
            borderBottom: `9px solid ${drawing.color}`,
          }}
        />
      </MarkerContent>
    </MapMarker>
  );
}

function DrawingEditor({
  drawing,
  onClose,
}: {
  drawing: Drawing;
  onClose: () => void;
}) {
  return (
    <div className="w-52">
      <input
        value={drawing.name ?? ""}
        aria-label="名称"
        placeholder={drawing.kind === "polygon" ? "区域名称" : "线条名称"}
        className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(e) => db.drawings.update(drawing.id, { name: e.target.value })}
      />
      <div className="mt-2 flex items-center justify-between">
        <ColorDots
          value={drawing.color}
          onChange={(color) => db.drawings.update(drawing.id, { color })}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="删除"
          onClick={async () => {
            await db.drawings.delete(drawing.id);
            onClose();
          }}
        >
          <Trash2 className="text-destructive" />
        </Button>
      </div>
      {drawing.kind === "line" && (
        <label className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={drawing.arrow ?? false}
            onChange={(e) =>
              db.drawings.update(drawing.id, { arrow: e.target.checked })
            }
          />
          显示终点箭头
        </label>
      )}
    </div>
  );
}

/** 取点进行中的虚线预览 + 顶点小圆点 */
export function DraftOverlay() {
  const activeTool = useAppStore((s) => s.activeTool);
  const draftCoords = useAppStore((s) => s.draftCoords);

  const previewCoords = useMemo(() => {
    if (!activeTool || activeTool === "note" || draftCoords.length < 2) {
      return null;
    }
    // 多边形预览首尾相连
    return activeTool === "drawPolygon" && draftCoords.length >= 3
      ? [...draftCoords, draftCoords[0]]
      : draftCoords;
  }, [activeTool, draftCoords]);

  if (!activeTool || activeTool === "note") return null;

  return (
    <>
      {previewCoords && (
        <MapRoute
          id="draft-preview"
          coordinates={previewCoords as [number, number][]}
          color="#3b82f6"
          width={2}
          dashArray={[2, 2]}
          interactive={false}
        />
      )}
      {draftCoords.map(([lng, lat], i) => (
        <MapMarker key={i} longitude={lng} latitude={lat}>
          <MarkerContent className="pointer-events-none">
            <div className="size-2.5 rounded-full border-2 border-background bg-primary shadow" />
          </MarkerContent>
        </MapMarker>
      ))}
    </>
  );
}

/** 绘制图层：线条与区域分两个 GeoJSON 源（线条不产生填充），点击弹出编辑 */
export function DrawingLayer() {
  const drawings = useLiveQuery(() => db.drawings.toArray(), []);
  const showPolygonArea = useAppStore((s) => s.showPolygonArea);
  const editingMark = useAppStore((s) => s.editingMark);
  const [selected, setSelected] = useState<{
    id: string;
    lng: number;
    lat: number;
  } | null>(null);

  const polygonData = useMemo<FeatureCollection<Polygon, DrawingProps>>(
    () => ({
      type: "FeatureCollection",
      features: (drawings ?? [])
        .filter((d) => d.kind === "polygon")
        .map((d) => toFeature(d) as Feature<Polygon, DrawingProps>),
    }),
    [drawings],
  );
  const lineData = useMemo<FeatureCollection<LineString, DrawingProps>>(
    () => ({
      type: "FeatureCollection",
      features: (drawings ?? [])
        .filter((d) => d.kind === "line")
        .map((d) => toFeature(d) as Feature<LineString, DrawingProps>),
    }),
    [drawings],
  );

  // 进入端点编辑时关掉编辑弹窗，避免与拖拽把手叠在一起
  // （setTimeout 让 setState 落在 effect 之外，满足 react-hooks 规则）
  useEffect(() => {
    if (!editingMark) return;
    const t = setTimeout(() => setSelected(null), 0);
    return () => clearTimeout(t);
  }, [editingMark]);

  if (!drawings) return null;
  const selectedDrawing = selected
    ? drawings.find((d) => d.id === selected.id)
    : undefined;
  const editingDrawing =
    editingMark?.type === "drawing"
      ? drawings.find((d) => d.id === editingMark.id)
      : undefined;

  const onFeatureClick = (e: {
    feature: { properties: DrawingProps };
    longitude: number;
    latitude: number;
  }) =>
    setSelected({
      id: e.feature.properties.id,
      lng: e.longitude,
      lat: e.latitude,
    });

  return (
    <>
      {polygonData.features.length > 0 && (
        <MapGeoJSON
          id="drawings-polygons"
          data={polygonData}
          promoteId="id"
          interactive
          fillPaint={{
            "fill-color": ["get", "color"],
            "fill-opacity": 0.25,
          }}
          linePaint={{
            "line-color": ["get", "color"],
            "line-width": 2,
          }}
          onClick={onFeatureClick}
        />
      )}
      {lineData.features.length > 0 && (
        <MapGeoJSON
          id="drawings-lines"
          data={lineData}
          promoteId="id"
          interactive
          fillPaint={false}
          linePaint={{
            "line-color": ["get", "color"],
            "line-width": 2,
          }}
          onClick={onFeatureClick}
        />
      )}

      {/* 线条终点箭头（按 arrow 开关） */}
      {drawings
        .filter((d) => d.kind === "line" && d.arrow && d.coordinates.length >= 2)
        .map((d) => (
          <LineArrowMarker key={`${d.id}-arrow`} drawing={d} />
        ))}

      {/* 区域面积标签：顶点质心处的 pill，按开关显示 */}
      {showPolygonArea &&
        drawings
          .filter((d) => d.kind === "polygon")
          .map((d) => {
            const [lng, lat] = ringCentroid(d.coordinates);
            return (
              <MapMarker key={`${d.id}-area`} longitude={lng} latitude={lat}>
                <MarkerContent className="pointer-events-none">
                  <div
                    className="rounded border bg-background/90 px-1 py-px text-[10px] font-semibold whitespace-nowrap shadow-sm"
                    style={{ color: d.color }}
                  >
                    {formatArea(polygonAreaSquareMeters(d.coordinates))}
                  </div>
                </MarkerContent>
              </MapMarker>
            );
          })}

      {/* 端点编辑把手：拖拽实时写回 DB（polygon 闭合环的重复末点不显示把手） */}
      {editingDrawing &&
        editingDrawing.coordinates
          .slice(
            0,
            editingDrawing.kind === "polygon"
              ? editingDrawing.coordinates.length - 1
              : editingDrawing.coordinates.length,
          )
          .map(([lng, lat], i) => (
            <MapMarker
              key={`edit-${i}`}
              longitude={lng}
              latitude={lat}
              draggable
              onDrag={(p) => {
                const next = editingDrawing.coordinates.slice();
                next[i] = [p.lng, p.lat];
                // polygon 首点移动时同步闭合末点
                if (editingDrawing.kind === "polygon" && i === 0) {
                  next[next.length - 1] = [p.lng, p.lat];
                }
                db.drawings.update(editingDrawing.id, { coordinates: next });
              }}
            >
              <MarkerContent>
                <div
                  className="size-3 cursor-grab rounded-full border-2 border-background shadow-md active:cursor-grabbing"
                  style={{ backgroundColor: editingDrawing.color }}
                />
              </MarkerContent>
            </MapMarker>
          ))}

      {selected && selectedDrawing && (
        <MapPopup
          longitude={selected.lng}
          latitude={selected.lat}
          closeButton
          closeOnClick={false}
          focusAfterOpen={false}
          onClose={() => setSelected(null)}
        >
          <DrawingEditor drawing={selectedDrawing} onClose={() => setSelected(null)} />
        </MapPopup>
      )}
    </>
  );
}
