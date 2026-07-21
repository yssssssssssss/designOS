#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORTS_DIR="$ROOT_DIR/.ports"
BACKEND_PORT="${BACKEND_PORT:-$( [ -f "$PORTS_DIR/backend" ] && cat "$PORTS_DIR/backend" || echo 8090 )}"
FRONTEND_PORT="${FRONTEND_PORT:-$( [ -f "$PORTS_DIR/frontend" ] && cat "$PORTS_DIR/frontend" || echo 3000 )}"

pid_alive() {
  pid_file="$1"
  [ -f "$pid_file" ] || return 1
  pid="$(cat "$pid_file")"
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null
}

port_pid() {
  port="$1"
  lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | head -1 || true
}

print_service_status() {
  name="$1"
  port="$2"
  pid_file="$3"
  health_url="$4"

  saved_pid=""
  [ -f "$pid_file" ] && saved_pid="$(cat "$pid_file")"
  listener_pid="$(port_pid "$port")"
  http_code="$(curl -s -o /dev/null -w "%{http_code}" "$health_url" 2>/dev/null || true)"

  if pid_alive "$pid_file" && [ "$listener_pid" = "$saved_pid" ] && [ "$http_code" = "200" ]; then
    echo "$name: 运行中 (端口 $port, PID $saved_pid)"
    return
  fi

  echo "$name: 异常或未运行 (端口 $port)"
  if [ -n "$saved_pid" ]; then
    if pid_alive "$pid_file"; then
      echo "  PID文件: $saved_pid (存活)"
    else
      echo "  PID文件: $saved_pid (已失效)"
    fi
  else
    echo "  PID文件: 不存在"
  fi

  if [ -n "$listener_pid" ]; then
    echo "  端口监听: PID $listener_pid"
  else
    echo "  端口监听: 无"
  fi

  if [ -n "$http_code" ] && [ "$http_code" != "000" ]; then
    echo "  HTTP状态: $http_code"
  else
    echo "  HTTP状态: 不可达"
  fi
}

print_service_status "后端" "$BACKEND_PORT" "$PORTS_DIR/backend.pid" "http://localhost:$BACKEND_PORT/health"
print_service_status "前端" "$FRONTEND_PORT" "$PORTS_DIR/frontend.pid" "http://localhost:$FRONTEND_PORT"
