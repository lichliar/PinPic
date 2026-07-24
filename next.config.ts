import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // 仓库外层还有一份 mapcn 的 package-lock.json，固定 workspace root 避免 Turbopack 误判
  turbopack: {
    root: path.resolve(import.meta.dirname),
  },
};

export default nextConfig;
