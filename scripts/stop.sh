#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORTS_DIR="$ROOT_DIR/.ports"

cd "$ROOT_DIR"

if [ -f "$PORTS_DIR/backend.pid" ]; then
  kill "$(cat "$PORTS_DIR/backend.pid")" 2>/dev/null || true
fi

if [ -f "$PORTS_DIR/frontend.pid" ]; then
  kill "$(cat "$PORTS_DIR/frontend.pid")" 2>/dev/null || true
fi

pkill -f "[d]esignOS/backend/node_modules/.bin/ts-node-dev" 2>/dev/null || true
pkill -f "[d]esignOS/backend/node_modules/ts-node-dev/lib/wrap.js src/index.ts" 2>/dev/null || true
pkill -f "[d]esignOS/frontend/node_modules/.bin/vite" 2>/dev/null || true

rm -rf "$PORTS_DIR" .port
echo "DesignOS 已停止"
