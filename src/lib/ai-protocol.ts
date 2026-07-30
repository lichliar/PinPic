/**
 * AI 功能共享协议类型。
 * 服务端路由（src/app/api/ai/*）与客户端（聊天面板、动作执行器）共用。
 */

/** AI 可请求的动作清单。浏览器端动作执行器逐条执行。 */
export type AiAction =
  | { action: "flyTo"; lng: number; lat: number; zoom?: number }
  | {
      action: "addNote";
      lng: number;
      lat: number;
      text: string;
      kind?: "pin" | "text";
      color?: string;
    }
  | { action: "addPin"; lng: number; lat: number; name?: string; note?: string }
  | {
      action: "addRoute";
      name: string;
      color?: string;
      waypoints: [number, number][];
    };

/** 当前地图视野（bbox），用于 geocoding 偏置与上下文注入。 */
export interface AiViewBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface AiChatRequest {
  question: string;
  /** 指定使用的 CLI；缺省由服务端自动选择。 */
  cli?: "kimi" | "claude";
  context?: {
    view?: AiViewBox;
    /** 已有图钉/笔记摘要，避免重复标注。 */
    existing?: { name?: string; lng: number; lat: number }[];
  };
}

/** 模型第一轮输出的候选地点（只给名称与介绍，坐标由服务端 geocode 获得）。 */
export interface AiPlaceCandidate {
  name: string;
  /** 交给 geocoding 服务的查询词，应包含城市等限定信息。 */
  searchQuery: string;
  /** 给用户的丰富介绍文字。 */
  description: string;
}

export interface AiChatResponse {
  ok: boolean;
  /** 模型的文字回答，展示在聊天面板。 */
  answer: string;
  /** 已校验的动作清单，客户端按序执行。 */
  actions: AiAction[];
  /** geocode 失败的地点名称。 */
  geocodeFailures?: string[];
  cliUsed?: string;
  error?: string;
}

export interface AiCliInfo {
  id: "kimi" | "claude";
  name: string;
  available: boolean;
  path?: string;
  version?: string;
}

export interface AiStatusResponse {
  clis: AiCliInfo[];
}

export interface GeocodeResult {
  displayName: string;
  lng: number;
  lat: number;
  type?: string;
  importance?: number;
}
