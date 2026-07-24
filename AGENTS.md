<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Pinpic 架构约定

个人照片地图标记应用：EXIF 自动落点 + 手动建钉，单机无后端，数据全在浏览器 IndexedDB。

## 关键约束

- **SSR**：MapLibre 和 Dexie 都是浏览器专属。入口是 `src/app/page.tsx`（server）→ `app-shell-loader.tsx`（`dynamic({ssr:false})`，Next 16 要求 ssr:false 只能在 client 组件）→ `app-shell.tsx`。任何引用 map/dexie 的组件都必须在 `'use client'` 边界内。
- **UI 组件库是 Base UI 版 shadcn**（不是 Radix）：trigger 用 `render={<Button/>}` 而不是 `asChild`；`src/components/ui/**` 和 `src/hooks/**` 是第三方生成代码，不 lint、不改写法。
- **maplibre-gl 锁定 v5**：`src/components/ui/map.tsx`（mapcn 组件）依赖 v5 的默认导出，v6 已移除，升级 maplibre 前必须先适配该文件。

## 数据层（src/lib/db.ts，Dexie）

- `pins`（图钉：地图锚点，lng/lat，source: auto|manual）、`photos`（N:1 属于图钉，`pinId: null` = 待定位）、`albums`（图钉单相册，文件夹模型）。
- `photos.albumId` 是所属图钉 albumId 的冗余，改图钉相册必须走 `src/lib/pins.ts` 的 `assignPinToAlbum` 级联更新。
- schema 变更：在 db.ts 递增 `version(n).stores(...).upgrade(...)`，并同步提升 `src/lib/backup.ts` 的 `BACKUP_VERSION`。
- 照片 Blob 直接存 IndexedDB（2048px WebP + 320px 缩略图，原图不存）。

## 状态分层

- **数据状态**：一律 `useLiveQuery`（dexie-react-hooks）直查 Dexie，写入后自动响应刷新，不做手动缓存同步。
- **UI 状态**：`src/store/app-store.ts`（zustand）——选中、灯箱、建钉/放置模式、`flyTo` 请求（`seq` 自增触发 `MapController` 的 `easeTo`）。

## 不变量

- object URL 只能经 `src/lib/blob-urls.ts` acquire/release；`<img>` 渲染只走 `photo-thumb.tsx`。
- 地图点击处理统一在 `map-controller.tsx` 的 `MapClickHandler`（建钉 / 放置照片 / 取消选中），命中 `.maplibregl-marker` 的点击必须忽略。
- exifr 解析不能用 `pick` 白名单（会过滤掉 GPS）。
- 聚类用 supercluster + HTML MapMarker（`photo-markers.tsx`），不用 mapcn 的 MapClusterLayer（只画圆圈，不符合照片优先设计）。
