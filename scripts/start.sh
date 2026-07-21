#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORTS_DIR="$ROOT_DIR/.ports"
BACKEND_LOG="/tmp/dos-backend.log"
FRONTEND_LOG="/tmp/dos-frontend.log"
BACKEND_PORT="${BACKEND_PORT:-8090}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"

cd "$ROOT_DIR"
rm -rf "$PORTS_DIR" .port
mkdir -p "$PORTS_DIR"

if lsof -nP -iTCP:"$BACKEND_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "后端端口 $BACKEND_PORT 已被占用，请先运行 npm run stop 或手动释放端口"
  exit 1
fi

if lsof -nP -iTCP:"$FRONTEND_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "前端端口 $FRONTEND_PORT 已被占用，请先运行 npm run stop 或手动释放端口"
  exit 1
fi

start_service() {
  name="$1"
  dir="$2"
  log_file="$3"
  pid_file="$4"
  shift 4

  node - "$dir" "$log_file" "$pid_file" "$@" <<'NODE'
const fs = require('fs');
const { spawn } = require('child_process');

const [, , cwd, logFile, pidFile, command, ...args] = process.argv;
const out = fs.openSync(logFile, 'a');
const child = spawn(command, args, {
  cwd,
  detached: true,
  stdio: ['ignore', out, out],
});

fs.writeFileSync(pidFile, `${child.pid}\n`);
child.unref();
NODE
}

print_log_tail() {
  log_file="$1"
  if [ -f "$log_file" ]; then
    echo "最近日志:"
    tail -n 80 "$log_file"
  fi
}

start_service "后端" "$ROOT_DIR/backend" "$BACKEND_LOG" "$PORTS_DIR/backend.pid" env "PORT=$BACKEND_PORT" ./node_modules/.bin/ts-node --transpile-only src/index.ts

echo "等待后端启动..."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if ! kill -0 "$(cat "$PORTS_DIR/backend.pid")" 2>/dev/null; then
    echo "后端进程已退出，请查看 $BACKEND_LOG"
    print_log_tail "$BACKEND_LOG"
    exit 1
  fi
  if curl -s http://localhost:"$BACKEND_PORT"/health >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

if ! curl -s http://localhost:"$BACKEND_PORT"/health >/dev/null 2>&1; then
  echo "后端启动失败，请查看 $BACKEND_LOG"
  print_log_tail "$BACKEND_LOG"
  exit 1
fi

start_service "前端" "$ROOT_DIR/frontend" "$FRONTEND_LOG" "$PORTS_DIR/frontend.pid" ./node_modules/.bin/vite --port "$FRONTEND_PORT"

echo "等待前端启动..."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if ! kill -0 "$(cat "$PORTS_DIR/frontend.pid")" 2>/dev/null; then
    echo "前端进程已退出，请查看 $FRONTEND_LOG"
    print_log_tail "$FRONTEND_LOG"
    exit 1
  fi
  if curl -s -o /dev/null -w "%{http_code}" http://localhost:"$FRONTEND_PORT" 2>/dev/null | grep -q 200; then
    break
  fi
  sleep 1
done

if ! curl -s -o /dev/null -w "%{http_code}" http://localhost:"$FRONTEND_PORT" 2>/dev/null | grep -q 200; then
  echo "前端启动失败，请查看 $FRONTEND_LOG"
  print_log_tail "$FRONTEND_LOG"
  exit 1
fi

echo "$BACKEND_PORT" > "$PORTS_DIR/backend"
echo "$FRONTEND_PORT" > "$PORTS_DIR/frontend"

echo "DesignOS 已启动"
npm run status
