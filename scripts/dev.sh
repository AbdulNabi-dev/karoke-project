#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"

if [ ! -x "$ROOT_DIR/backend/.venv/bin/uvicorn" ]; then
  echo "Backend virtualenv not found at backend/.venv. Set it up first (see docs/setup-macos.md)." >&2
  exit 1
fi

if [ ! -d "$ROOT_DIR/frontend/node_modules" ]; then
  echo "Frontend node_modules not found. Run: cd frontend && npm install" >&2
  exit 1
fi

cleanup() {
  echo ""
  echo "Stopping SyncKaraoke AI servers..."
  kill "${BACKEND_PID:-}" "${FRONTEND_PID:-}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starting FastAPI backend on http://0.0.0.0:8000 ..."
(cd "$ROOT_DIR/backend" && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload) &
BACKEND_PID=$!

echo "Starting Next.js frontend on http://0.0.0.0:3000 ..."
(cd "$ROOT_DIR/frontend" && npm run dev -- --hostname 0.0.0.0 --port 3000) &
FRONTEND_PID=$!

wait
