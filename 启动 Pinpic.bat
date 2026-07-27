@echo off
rem Pinpic 一键启动（Windows）—— 双击即可运行开发服务器并打开浏览器
rem 如需放到桌面：右键 -> 发送到 -> 桌面快捷方式

chcp 65001 >nul
setlocal

rem 前置检查：需要已安装 Node.js（https://nodejs.org）
where node >nul 2>nul || (
  echo [X] 未检测到 Node.js，请先从 https://nodejs.org 安装 LTS 版本后重试
  pause
  exit /b 1
)

rem 兼容两种放置方式：脚本在仓库根目录内，或与仓库文件夹同级
if exist "%~dp0package.json" (
  cd /d "%~dp0"
) else (
  cd /d "%~dp0pinpic" 2>nul || (
    echo [X] 找不到项目目录（请把本脚本放在 pinpic 仓库根目录内，或与 pinpic 文件夹同级）
    pause
    exit /b 1
  )
)

set PORT=3000

rem 首次运行先安装依赖
if not exist node_modules (
  echo 首次运行，正在安装依赖（需要几分钟）…
  call npm install || (
    echo [X] 依赖安装失败
    pause
    exit /b 1
  )
)

rem 如果服务器已在运行，直接打开浏览器
curl -s -o nul "http://localhost:%PORT%" && (
  echo [OK] Pinpic 已在运行，直接打开浏览器…
  start "" "http://localhost:%PORT%"
  exit /b 0
)

rem 后台等待服务器就绪后自动打开浏览器
start /min "" powershell -NoProfile -Command "foreach ($i in 1..60) { try { Invoke-WebRequest -UseBasicParsing 'http://localhost:%PORT%' | Out-Null; break } catch { Start-Sleep 1 } }; Start-Process 'http://localhost:%PORT%'"

echo 正在启动 Pinpic…（关闭本窗口即停止服务器）
call npm run dev
pause
