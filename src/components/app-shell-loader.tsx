"use client";

import { useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { resolveEntryMode } from "@/lib/workspaces";

// MapLibre 依赖浏览器环境，必须完全跳过 SSR。
// Next.js 16 中 ssr:false 只能在 Client Component 里使用，所以单独抽这个 loader。
const AppShell = dynamic(() => import("@/components/app-shell"), {
  ssr: false,
});
const Launcher = dynamic(() => import("@/components/launcher"), {
  ssr: false,
});

const subscribe = () => () => {};

/** 入口分流：localStorage/sessionStorage 只能客户端读，挂载后决定开始页还是主界面 */
export function AppShellLoader() {
  // 标准的"仅客户端渲染"模式：SSR 与 hydration 首帧走 getServerSnapshot（false）
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  if (!mounted) return null;
  return resolveEntryMode() === "launcher" ? <Launcher /> : <AppShell />;
}
