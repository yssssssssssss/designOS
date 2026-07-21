#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORTS_DIR="$ROOT_DIR/.ports"
BACKEND_PORT="${BACKEND_PORT:-$( [ -f "$PORTS_DIR/backend" ] && cat "$PORTS_DIR/backend" || echo 8090 )}"
FRONTEND_PORT="${FRONTEND_PORT:-$( [ -f "$PORTS_DIR/frontend" ] && cat "$PORTS_DIR/frontend" || echo 3000 )}"

cd "$ROOT_DIR"

kill_project_port() {
  port="$1"
  pids="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true)"
  for pid in $pids; do
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)"
    case "$cwd" in
      "$ROOT_DIR"|"$ROOT_DIR"/*)
        kill "$pid" 2>/dev/null || true
        ;;
    esac
  done
}

kill_project_cwd_processes() {
  subdir="$1"
  pattern="$2"
  pids="$(pgrep -f "$pattern" 2>/dev/null || true)"
  for pid in $pids; do
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)"
    case "$cwd" in
      "$ROOT_DIR/$subdir")
        kill "$pid" 2>/dev/null || true
        ;;
    esac
  done
}

if [ -f "$PORTS_DIR/backend.pid" ]; then
  kill "$(cat "$PORTS_DIR/backend.pid")" 2>/dev/null || true
fi

if [ -f "$PORTS_DIR/frontend.pid" ]; then
  kill "$(cat "$PORTS_DIR/frontend.pid")" 2>/dev/null || true
fi

pkill -f "[d]esignOS/backend/node_modules/.bin/ts-node-dev" 2>/dev/null || true
pkill -f "[d]esignOS/backend/node_modules/ts-node-dev/lib/wrap.js src/index.ts" 2>/dev/null || true
kill_project_cwd_processes "backend" "ts-node-dev --respawn --transpile-only src/index.ts"
kill_project_cwd_processes "backend" "ts-node --transpile-only src/index.ts"
pkill -f "[d]esignOS/frontend/node_modules/.bin/vite" 2>/dev/null || true
kill_project_cwd_processes "frontend" "node_modules/.bin/vite"
pkill -f "[d]esignOS/desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ." 2>/dev/null || true
pkill -f "[d]esignOS/native/macos/DesignOSAudioCaptureAgent/.build/.*/DesignOSAudioCaptureAgent" 2>/dev/null || true
kill_project_port "$BACKEND_PORT"
kill_project_port "$FRONTEND_PORT"

rm -rf "$PORTS_DIR" .port
echo "DesignOS 已停止"
