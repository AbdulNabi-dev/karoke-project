#!/usr/bin/env bash
set -euo pipefail

echo "=== SyncKaraoke AI Environment Check ==="
echo "Architecture: $(uname -m)"
echo "macOS: $(sw_vers -productVersion)"

check_cmd() {
  local name="$1"
  if command -v "$name" >/dev/null 2>&1; then
    echo "[OK] $name: $(command -v "$name")"
  else
    echo "[MISSING] $name"
  fi
}

check_cmd git
check_cmd node
check_cmd npm
check_cmd uv
check_cmd python3
check_cmd ffmpeg
check_cmd ffprobe

if [ -x "./backend/.venv/bin/python" ]; then
  echo "[OK] backend venv python: $(./backend/.venv/bin/python --version)"
else
  echo "[MISSING] backend/.venv (run: cd backend && uv venv --python 3.12 && uv pip install -e '.[dev]')"
fi

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ifconfig 2>/dev/null | awk '/inet / && $2 !~ /^127\./ && $2 !~ /^169\.254\./ {print $2; exit}' || true)"
if [ -n "$LAN_IP" ]; then
  echo "[OK] LAN IP: $LAN_IP"
else
  echo "[WARN] Could not detect LAN IP (Wi-Fi disconnected or different interface)"
fi
