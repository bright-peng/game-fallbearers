#!/bin/bash
# ============================================================
#  抬棺人 · Fallbearers-like 启动脚本 (macOS / Linux)
#  起本地服务器 + 打开浏览器 + 打印 iPhone 局域网地址
# ============================================================
cd "$(dirname "$0")" || exit 1
PORT=8321

# 端口已有服务器在跑就直接打开
if ! curl -s -o /dev/null "http://localhost:$PORT/index.html"; then
  if command -v python3 >/dev/null 2>&1; then
    nohup python3 -m http.server "$PORT" >/tmp/fallbearers-server.log 2>&1 &
    sleep 1
  elif command -v python >/dev/null 2>&1; then
    nohup python -m http.server "$PORT" >/tmp/fallbearers-server.log 2>&1 &
    sleep 1
  else
    echo "未找到 python/python3, 直接用浏览器打开 index.html"
    open "index.html" 2>/dev/null || xdg-open "index.html"
    exit 0
  fi
fi

URL="http://localhost:$PORT/index.html"
echo "抬棺人已启动: $URL"

# 打印局域网 IP, 供 iPhone 同玩
IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}')
if [ -n "$IP" ]; then
  echo "iPhone 同玩: 手机与本机连同一 Wi-Fi, 打开 http://$IP:$PORT/index.html"
  echo "            Safari 分享 → 添加到主屏幕 = 全屏 PWA"
fi

open "$URL" 2>/dev/null || xdg-open "$URL" 2>/dev/null
echo "(关闭本窗口不影响已启动的服务器; 停止服务器: pkill -f 'http.server $PORT')"