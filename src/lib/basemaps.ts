import type { StyleSpecification } from "maplibre-gl";
import type { MapStyleOption } from "@/components/ui/map";

/** 底图选项：carto = 默认矢量（跟随主题），osm / satellite 为栅格（不随主题变），osm3d = OpenFreeMap 矢量（3D 建筑） */
export type BasemapId = "carto" | "osm" | "satellite" | "osm3d";

export const BASEMAPS: { id: BasemapId; label: string }[] = [
  { id: "carto", label: "默认（跟随主题）" },
  { id: "osm", label: "OpenStreetMap" },
  { id: "osm3d", label: "OpenStreetMap 3D" },
  { id: "satellite", label: "卫星影像" },
];

// OpenFreeMap liberty 矢量样式（数据来自 OpenStreetMap，自带 glyphs，
// 高缩放级别下有 fill-extrusion 3D 建筑图层，配合 pitch 呈现 3D 效果）
const OSM_3D_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

// 项目自定义图层全是 line/fill/circle + HTML marker，不依赖 glyphs，
// 所以纯栅格样式（无 glyphs 字段）是安全的。
const osmStyle: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};

// Esri World Imagery + 地名标注叠加层（标签直接烘焙在栅格里，无需 glyphs）
const satelliteStyle: StyleSpecification = {
  version: 8,
  sources: {
    imagery: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    },
    labels: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    { id: "imagery", type: "raster", source: "imagery" },
    { id: "labels", type: "raster", source: "labels" },
  ],
};

/**
 * 传给 <Map styles={...}> 的值。carto 返回 undefined，让 Map 用内置的
 * 主题感知 Carto 矢量样式；栅格底图不随主题变化，light/dark 给同一份。
 */
export function basemapStyles(
  id: BasemapId,
): { light: MapStyleOption; dark: MapStyleOption } | undefined {
  if (id === "osm") return { light: osmStyle, dark: osmStyle };
  if (id === "satellite") return { light: satelliteStyle, dark: satelliteStyle };
  if (id === "osm3d") return { light: OSM_3D_STYLE_URL, dark: OSM_3D_STYLE_URL };
  return undefined;
}
