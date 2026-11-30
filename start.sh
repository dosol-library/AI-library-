#!/usr/bin/env sh
# AI 비서 오피스 실행 스크립트
#   ./start.sh            → http://127.0.0.1:4317
#   PORT=8080 ./start.sh  → 다른 포트
set -e
cd "$(dirname "$0")"

NODE_BIN="${NODE_BIN:-}"
if [ -z "$NODE_BIN" ]; then
  if command -v node >/dev/null 2>&1; then
    NODE_BIN="$(command -v node)"
  else
    for candidate in \
      /usr/local/bin/node \
      /opt/homebrew/bin/node \
      "$HOME/.local/lib/python3.12/site-packages/playwright/driver/node" \
      "$(dirname "$0")/../.local/lib/python3.12/site-packages/playwright/driver/node"
    do
      if [ -x "$candidate" ]; then NODE_BIN="$candidate"; break; fi
    done
  fi
fi

if [ -z "$NODE_BIN" ]; then
  echo "Node.js 18+ 가 필요합니다. https://nodejs.org 에서 설치한 뒤 다시 실행해 주세요." >&2
  exit 1
fi

exec "$NODE_BIN" server/server.mjs "$@"
