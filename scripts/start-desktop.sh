#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
FRONTEND_URL="${DESIGNOS_FRONTEND_URL:-http://localhost:3000}"
BACKEND_HOST="${DESIGNOS_BACKEND_HOST:-localhost:8080}"
AGENT_DIR="$ROOT_DIR/native/macos/DesignOSAudioCaptureAgent"
AGENT_PATH="${DESIGNOS_AUDIO_AGENT_PATH:-$AGENT_DIR/.build/debug/DesignOSAudioCaptureAgent}"
XCODE_DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

wait_for_url() {
  url="$1"
  label="$2"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if curl -s "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "$label 启动失败: $url"
  return 1
}

is_frontend_ready() {
  code="$(curl -s -o /dev/null -w "%{http_code}" "$FRONTEND_URL" 2>/dev/null || true)"
  [ "$code" = "200" ]
}

echo "检查 DesignOS Web 服务..."
if curl -s "http://$BACKEND_HOST/health" >/dev/null 2>&1 && is_frontend_ready; then
  echo "Web 服务已运行"
else
  echo "启动 Web 服务..."
  (cd "$ROOT_DIR" && npm start)
  wait_for_url "http://$BACKEND_HOST/health" "后端"
  wait_for_url "$FRONTEND_URL" "前端"
fi

if [ ! -x "$AGENT_PATH" ] || [ "${DESIGNOS_REBUILD_AGENT:-0}" = "1" ]; then
  echo "构建 macOS Audio Capture Agent..."
  (cd "$AGENT_DIR" && DEVELOPER_DIR="$XCODE_DEVELOPER_DIR" swift build)
fi

echo "构建 Electron 桌面端..."
(cd "$ROOT_DIR/desktop" && npm run build)

echo "启动 Electron 桌面端..."
echo "前端: $FRONTEND_URL"
echo "后端: $BACKEND_HOST"
echo "Agent: $AGENT_PATH"

cd "$ROOT_DIR/desktop"
DESIGNOS_FRONTEND_URL="$FRONTEND_URL" \
DESIGNOS_BACKEND_HOST="$BACKEND_HOST" \
DESIGNOS_AUDIO_AGENT_PATH="$AGENT_PATH" \
DESIGNOS_AUDIO_DEBUG="${DESIGNOS_AUDIO_DEBUG:-0}" \
./node_modules/.bin/electron .
