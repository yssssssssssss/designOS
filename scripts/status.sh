#!/usr/bin/env sh
set -eu

if curl -s http://localhost:8080/health >/dev/null 2>&1; then
  echo "后端: 运行中 (端口 8080)"
else
  echo "后端: 未运行 (固定端口 8080)"
fi

if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 2>/dev/null | grep -q 200; then
  echo "前端: 运行中 (端口 3000)"
else
  echo "前端: 未运行 (固定端口 3000)"
fi
