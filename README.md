# Pinpic · 照片地图

把你的照片钉在地图上。读取照片的 EXIF 定位信息自动落点，在地图上按地点回忆每一段旅程。

**单机应用**：没有账号、没有服务器，所有数据只保存在你自己的浏览器里（IndexedDB）。

## 功能

- 📍 **自动落点**：拖入照片，读取 EXIF GPS 自动钉到拍摄位置（30 米内自动合并为同一图钉）
- 📌 **手动建钉**：点击地图任意位置创建图钉，再挂照片；无定位的照片在"待定位"托盘里随时补位
- 🖼️ **照片优先的地图**：标记就是照片缩略图，缩小时自动聚合成"封面 + 数量"气泡
- 🕐 **时间线**：侧栏按天分组浏览，点击飞到地图对应位置
- 🗂️ **相册分组**：一个图钉归一个相册，地图和时间线联动筛选
- 🌗 **明暗主题**：底图自动切换（按 T 快速切换）
- 💾 **ZIP 备份**：一键导出/导入全部数据（照片 + 元数据），换设备不丢

## 技术栈

Next.js 16 · React 19 · MapLibre GL（[mapcn](https://github.com/AnmolSaini16/mapcn) 组件）· Tailwind 4 · shadcn/ui（Base UI）· Dexie（IndexedDB）· supercluster · exifr · JSZip

底图使用 [CARTO Basemaps](https://docs.carto.com/faqs/carto-basemaps)（基于 OpenStreetMap 数据，WGS-84 坐标系，与照片 EXIF GPS 天然对齐）。

## 本地开发

```bash
npm install
npm run dev    # http://localhost:3000
npm run build  # 生产构建
npm run lint
```

## 使用提示

- **上传**：工具栏"上传照片"，或直接把照片文件拖进窗口；选中某个图钉后上传会直接挂到该图钉
- **HEIC**（iPhone 默认格式）浏览器无法解码，请先转成 JPEG
- 照片在浏览器中压缩为 2048px WebP 存储，原图不会上传也不会保存，请自行保留原片
- 定期用"备份 → 导出"保存 ZIP；清理浏览器数据前务必先导出
