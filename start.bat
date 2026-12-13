@echo off
rem ============================================================
rem  抬棺人 · Fallbearers-like 启动脚本 (Windows)
rem  有 Python 就起本地服务器; 没有就直接用浏览器打开 index.html
rem ============================================================
cd /d "%~dp0"
set PORT=8321

rem 先探测端口是否已有服务器在跑(避免重复启动)
curl -s -o nul "http://localhost:%PORT%/index.html" 2>nul
if %errorlevel%==0 (
  echo 服务器已在运行, 直接打开浏览器...
  start "" "http://localhost:%PORT%/index.html"
  goto :end
)

where python >nul 2>nul
if %errorlevel%==0 (
  echo 启动本地服务器: http://localhost:%PORT%
  echo 关闭本窗口即停止服务器。
  start "抬棺人-服务器" /min cmd /c "python -m http.server %PORT%"
  timeout /t 1 /nobreak >nul
  start "" "http://localhost:%PORT%/index.html"
  echo.
  echo iPhone 同玩: 手机与本机连同一 Wi-Fi, 用 ipconfig 查本机 IP,
  echo 手机浏览器打开 http://本机IP:%PORT%/index.html
  goto :end
)

where py >nul 2>nul
if %errorlevel%==0 (
  echo 启动本地服务器: http://localhost:%PORT%
  start "抬棺人-服务器" /min cmd /c "py -m http.server %PORT%"
  timeout /t 1 /nobreak >nul
  start "" "http://localhost:%PORT%/index.html"
  goto :end
)

echo 未检测到 Python, 直接用浏览器打开 index.html
echo (存档/离线缓存等功能可能受浏览器 file:// 限制, 游戏本体可玩)
start "" "index.html"

:end