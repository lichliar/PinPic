"use client";

import dynamic from "next/dynamic";

// MapLibre 依赖浏览器环境，必须完全跳过 SSR。
// Next.js 16 中 ssr:false 只能在 Client Component 里使用，所以单独抽这个 loader。
const AppShell = dynamic(() => import("@/components/app-shell"), {
  ssr: false,
});

export function AppShellLoader() {
  return <AppShell />;
}
