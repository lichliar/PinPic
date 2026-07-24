import Dexie, { type Table } from "dexie";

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

export class PinpicDB extends Dexie {
  pins!: Table<Pin, string>;
  photos!: Table<Photo, string>;
  albums!: Table<Album, string>;

  constructor() {
    super("pinpic");
    //  schema 变更时递增版本号并在此追加 upgrade
    this.version(1).stores({
      pins: "id, albumId, createdAt",
      photos: "id, pinId, albumId, takenAt",
      albums: "id, createdAt",
    });
  }
}

export const db = new PinpicDB();
