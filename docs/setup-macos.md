# SyncKaraoke AI — Installation & Launch Guide (macOS Apple Silicon)

Target machine: **MacBook Air M5, 16 GB unified memory, macOS**.

## 1. Architecture Overview

SyncKaraoke AI operates as a lightweight, zero-cloud, zero-AI **companion karaoke player**:

- **Apple Music** stays a completely separate macOS application (SyncKaraoke does not capture, process, or extract Apple Music audio or lyrics). Lower Apple Music volume manually when singing.
- **MacBook (Dashboard / Master Clock):**
  - Upload single or multiple separately prepared instrumental audio files (`MP3`, `WAV`, `FLAC`, `M4A`, `OGG`, `AAC`, `OPUS`, `WEBM`).
  - Organize tracks into playlists.
  - Play, pause, seek, adjust volume/mute, and change playback speed (`0.5×`–`2.0×`) using a single authoritative Web Audio `AudioContext` clock.
  - Import user-supplied or properly licensed timestamped lyrics (`LRC`, Enhanced word-timed `LRC`, `JSON`), or time them manually with **Tap-to-Sync**.
  - Generate QR pairing sessions for phones on the same Wi-Fi network.
- **Mobile Browser (Read-Only Lyrics Display):**
  - Word-by-word highlighting & upcoming lines.
  - Adjustable font size.
  - **Full-screen lyrics mode** (uses browser Fullscreen API with CSS immersive fallback for iOS Safari).
  - Live WebSocket sync for playback position, play/pause, seek events, playback speed, and word-level lyrics timing.
  - Audio never plays independently on the mobile device.
- **Offline Support:**
  - Previously uploaded instrumental files and stored lyrics live on local disk (`storage/`) and SQLite (`storage/db/synckaraoke.sqlite`).
  - Tracks can also be pinned to browser **IndexedDB** via **Save Offline** inside the Studio player.
  - All mobile sync operates over local Wi-Fi — no internet or cloud dependency required.

## 2. Prerequisites

- **Node.js 22+** and **npm**
- **`uv`** (`~/.local/bin/uv`) managing isolated **Python 3.12** in `backend/.venv`
- `imageio-ffmpeg` is bundled directly in `backend/pyproject.toml` so duration probing and waveform extraction work out-of-the-box without requiring Homebrew. *(Optional: `brew install ffmpeg` if you prefer a global binary.)*

No Demucs, PyTorch, MLX, or Whisper packages are required.

## 3. Setup

### Backend
```bash
cd backend
~/.local/bin/uv venv --python 3.12
~/.local/bin/uv pip install -e ".[dev]"
cp .env.example .env   # optional customization
```

### Frontend
```bash
cd frontend
npm install
```

## 4. Launch Both Servers

From the project root:

```bash
./scripts/check-env.sh
./scripts/dev.sh
```

- **Studio Dashboard:** `http://localhost:3000`
- **Instrumental Library:** `http://localhost:3000/library`
- **Playlists:** `http://localhost:3000/playlists`
- **Settings & Offline Cache:** `http://localhost:3000/settings`
- **Backend API Docs:** `http://localhost:8000/docs`

## 5. Pairing a Mobile Device (QR Code)

1. Connect your MacBook and phone to the **same local Wi-Fi network**.
2. Open an instrumental track in Studio (`/songs/<id>`) and click **Pair Mobile**.
3. Scan the QR code with your phone camera (opens `http://<mac-lan-ip>:3000/mobile?session=...&token=...`).
4. Tap the **Full-screen** icon on mobile and adjust font size as needed.
5. If macOS asks to allow incoming local network connections for Python/Node, click **Allow**.

> **Audio output device note:** Switching audio output devices inside the browser uses `AudioContext.setSinkId()`, supported in Chrome/Edge/Arc on macOS. In Safari, switch output devices via macOS Sound settings.

## 6. Importing Timestamped Lyrics

Open any track → scroll to **Timestamped Lyrics Editor** → click **Import LRC / JSON**:

- **Enhanced word-timed LRC:**
  ```text
  [00:12.00]<00:12.00>First <00:12.60>sung <00:13.20>line
  ```
- **Standard LRC** (words evenly spaced across each line):
  ```text
  [00:12.00]First sung line
  [00:16.50]Second line
  ```
- **JSON:** Object with `"lines"` array containing `text`, `start_ms`, `end_ms`, and optional `words` array.

Saving or importing pushes word-level lyrics timing instantly to connected mobile devices over WebSockets.

## 7. Verification Commands

```bash
# Backend lint + tests
cd backend && .venv/bin/ruff check app tests && .venv/bin/pytest -v

# Frontend unit tests, typecheck & production build
cd frontend && npm test && npm run typecheck && npm run build
```
