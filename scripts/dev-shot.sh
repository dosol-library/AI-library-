#!/usr/bin/env sh
# 개발용: 서버를 잠깐 띄우고 브라우저 동작 검사 + 스크린샷을 찍은 뒤 서버를 종료합니다.
#   ./scripts/dev-shot.sh          (Playwright Python 패키지가 필요합니다)
#   LIVE=1 OFFICE_URL=https://your-worker.workers.dev OFFICE_PASSWORD=... ./scripts/dev-shot.sh
set -e
cd "$(dirname "$0")/.."

export PATH="/workspace/.local/bin:$PATH"
PORT="${PORT:-4317}"

# 이 작업 환경에서만 필요한 경로 (일반 PC에서는 무시됩니다)
if [ -d /workspace/.libs/usr/lib/x86_64-linux-gnu ]; then
  LD_LIBRARY_PATH="/workspace/.libs/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  export LD_LIBRARY_PATH
fi
if [ -d /workspace/.pw-browsers ]; then
  PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers
  export PLAYWRIGHT_BROWSERS_PATH
fi
if [ -d /workspace/.tmp ]; then
  TMPDIR=/workspace/.tmp
  export TMPDIR
fi

if [ "${LIVE:-0}" = "1" ]; then
  PREVIEW_PREFIX="${PREVIEW_PREFIX:-preview-dosol}"
  export PREVIEW_PREFIX
  python3 scripts/check-ui.py
  exit $?
fi

export PORT
export OFFICE_DATA_DIR="${OFFICE_DATA_DIR:-$(mktemp -d)}"

./start.sh > "${OFFICE_DATA_DIR}/server.log" 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT INT TERM

for _ in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:${PORT}/api/health" >/dev/null; then break; fi
  sleep 0.25
done

export OFFICE_URL="http://127.0.0.1:${PORT}"
PREVIEW_PREFIX="${PREVIEW_PREFIX:-preview-dosol-local}"
export PREVIEW_PREFIX

python3 scripts/check-ui.py
