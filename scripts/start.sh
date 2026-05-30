#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORTS_DIR="$ROOT_DIR/.ports"
BACKEND_LOG="/tmp/dos-backend.log"
FRONTEND_LOG="/tmp/dos-frontend.log"

cd "$ROOT_DIR"
rm -rf "$PORTS_DIR" .port
mkdir -p "$PORTS_DIR"

if lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "后端固定端口 8080 已被占用，请先运行 npm run stop 或手动释放端口"
  exit 1
fi

if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "前端固定端口 3000 已被占用，请先运行 npm run stop 或手动释放端口"
  exit 1
fi

(cd "$ROOT_DIR/backend" && nohup ./node_modules/.bin/ts-node-dev --respawn --transpile-only src/index.ts </dev/null > "$BACKEND_LOG" 2>&1 & echo $! > "$PORTS_DIR/backend.pid")

echo "等待后端启动..."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -s http://localhost:8080/health >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

if ! curl -s http://localhost:8080/health >/dev/null 2>&1; then
  echo "后端启动失败，请查看 $BACKEND_LOG"
  exit 1
fi

(cd "$ROOT_DIR/frontend" && nohup ./node_modules/.bin/vite </dev/null > "$FRONTEND_LOG" 2>&1 & echo $! > "$PORTS_DIR/frontend.pid")

echo "DesignOS 已启动"
sleep 3
npm run status
