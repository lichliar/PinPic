import Dexie, { type Table } from "dexie";
import { currentDbName, processPendingDeletes } from "@/lib/workspaces";
import { markDirty } from "@/lib/dirty";

/** 图钉：地图上的锚点，一个图钉可挂多张照片 */
export interface Pin {
  id: string;
  lng: number;
  lat: number;
  name?: string;
  note?: string;
  albumId: string | null;
  source: "auto" | "manual";
  createdAt: number;
}

/** 照片：pinId 为 null 表示"待定位"（无 GPS 或尚未放置） */
export interface Photo {
  id: string;
  pinId: string | null;
  /** 冗余自所属图钉，便于按相册过滤；随图钉级联更新 */
  albumId: string | null;
  /** EXIF DateTimeOriginal，回退 file.lastModified */
  takenAt: number;
  /** 拍摄时的原始 GPS（仅记录，不随图钉拖动变化） */
  originalLng?: number;
  originalLat?: number;
  width: number;
  height: number;
  note?: string;
  originalName: string;
  /** 展示版：最长边 2048px WebP q0.8 */
  blob: Blob;
  /** 缩略图：最长边 320px WebP q0.7 */
  thumbBlob: Blob;
  createdAt: number;
}

export interface Album {
  id: string;
  name: string;
  coverPhotoId?: string;
  createdAt: number;
}

/** 自由标记点：不带照片的文字标注 */
export interface MapNote {
  id: string;
  lng: number;
  lat: number;
  text: string;
  color: string;
  /** 渲染形态：缺省 pin（图钉图标，悬停看文字）；text 为纯文字标注，文字直接常显在地图上。
   *  非索引字段，不需要 schema 升级（同 Drawing.arrow） */
  kind?: "pin" | "text";
  /** 以下文字样式仅 kind="text" 有意义，均为非索引字段 */
  /** 字号 px，缺省 14 */
  fontSize?: number;
  /** CSS font-family，缺省（null/undefined）为系统无衬线 */
  fontFamily?: string | null;
  /** 背景色 hex，缺省（null/undefined）为无背景 */
  bgColor?: string | null;
  /** 背景不透明度 0–1，缺省 1 */
  bgOpacity?: number;
  createdAt: number;
}

/** 路网规划出行方式（OSRM profile）；缺省表示手绘直线 */
export type RouteMode = "driving" | "walking" | "cycling";

/** 路线：有序的途经点快照坐标（不引用图钉，图钉拖动不影响路线） */
export interface TravelRoute {
  id: string;
  name: string;
  color: string;
  waypoints: [number, number][];
  /** 路网规划的完整路径（非索引字段）；有值时连线/长度用它，途经点只作锚点 */
  path?: [number, number][];
  /** 规划时的出行方式；拖动途经点后按它重新规划，失败则退回直线 */
  mode?: RouteMode;
  createdAt: number;
}

/** 绘制图形：线条 / 多边形区域（coordinates 为闭合环当 kind=polygon） */
export interface Drawing {
  id: string;
  kind: "line" | "polygon";
  coordinates: [number, number][];
  color: string;
  name?: string;
  /** 终点箭头（仅 kind=line 有意义；非索引字段，不需要 schema 升级） */
  arrow?: boolean;
  createdAt: number;
}

export class PinpicDB extends Dexie {
  pins!: Table<Pin, string>;
  photos!: Table<Photo, string>;
  albums!: Table<Album, string>;
  notes!: Table<MapNote, string>;
  routes!: Table<TravelRoute, string>;
  drawings!: Table<Drawing, string>;

  constructor(name: string) {
    super(name);
    //  schema 变更时递增版本号并在此追加 upgrade
    this.version(1).stores({
      pins: "id, albumId, createdAt",
      photos: "id, pinId, albumId, takenAt",
      albums: "id, createdAt",
    });
    // v2：标注三件套（纯新增表，无需 upgrade）
    this.version(2).stores({
      notes: "id, createdAt",
      routes: "id, createdAt",
      drawings: "id, createdAt",
    });
  }
}

/** 数据库名由当前项目决定（lib/workspaces.ts）；切换项目即整页 reload */
// 打开当前库之前，先清理"删除当前项目"时登记的待删数据库
processPendingDeletes();
export const db = new PinpicDB(currentDbName());

// 任何表的增删改都标记未保存更改（lib/dirty.ts），用于退出/切换时的保存提示。
// 只挂在单例上：导入到新项目用的是独立 PinpicDB 实例，不会误标脏。
for (const table of [db.pins, db.photos, db.albums, db.notes, db.routes, db.drawings]) {
  table.hook("creating", () => markDirty());
  table.hook("updating", () => markDirty());
  table.hook("deleting", () => markDirty());
}
