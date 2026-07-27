#!/bin/bash
# Pinpic 一键启动 —— 双击即可运行开发服务器并打开浏览器
# 如需放到桌面：右键 → 制作替身，把替身拖到桌面即可

# 兼容两种放置方式：脚本在仓库根目录内，或与仓库文件夹同级
if [ -f "$(dirname "$0")/package.json" ]; then
  cd "$(dirname "$0")"
else
  cd "$(dirname "$0")/pinpic" || {
    echo "❌ 找不到项目目录（请把本脚本放在 pinpic 仓库根目录内，或与 pinpic 文件夹同级）"
    read -r -p "按回车退出…"
    exit 1
  }
fi

PORT=3000

# 如果服务器已在运行，直接打开浏览器
if curl -s -o /dev/null "http://localhost:$PORT"; then
  echo "✅ Pinpic 已在运行，直接打开浏览器…"
  open "http://localhost:$PORT"
  exit 0
fi

# 后台等待服务器就绪后自动打开浏览器
(
  for i in $(seq 1 60); do
    if curl -s -o /dev/null "http://localhost:$PORT"; then
      open "http://localhost:$PORT"
      exit 0
    fi
    sleep 1
  done
) &

echo "🚀 正在启动 Pinpic…（关闭本窗口即停止服务器）"
npm run dev
