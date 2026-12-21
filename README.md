# SyncKaraoke AI

Lightweight, offline-first karaoke instrumental player and dual-device synchronized lyrics application for **MacBook Air M5 (16 GB RAM, macOS)**.

## Architecture Change Summary

- **Removed:** Mandatory AI vocal separation, Demucs (`audio-separator`), Whisper (`mlx-whisper` / `stable-ts`), background AI job queue, and cloud AI stubs.
- **Preserved & Enhanced:** Dashboard, instrumental song library, single/batch uploads, SHA-256 deduplication, waveform scrubber, playlists, QR code pairing, mobile browser lyrics view (now with **full-screen lyrics mode**), IndexedDB offline cache, and WebSocket clock synchronization (now distributing **playback speed** and **word-level lyrics timing** live).
- **Apple Music Workflow:** Apple Music remains a completely separate macOS application. SyncKaraoke never extracts, processes, or accesses Apple Music audio or lyrics — users lower Apple Music volume manually and play their own separately prepared instrumental files alongside user-supplied or licensed timestamped lyrics (LRC, Enhanced word-timed LRC, JSON, or manual Tap-to-Sync).

## Quick Start

```bash
./scripts/check-env.sh
./scripts/dev.sh
```

- **Studio Dashboard:** http://localhost:3000
- **Backend API Docs:** http://localhost:8000/docs
- **Health Check:** http://localhost:8000/api/system/health

See [docs/setup-macos.md](docs/setup-macos.md) for full installation, mobile QR pairing, offline usage, and verification instructions.
