from __future__ import annotations

import array
import json
import logging
import mimetypes
import re
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import StreamingResponse
from mutagen import File as MutagenFile
from mutagen import MutagenError

logger = logging.getLogger(__name__)

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".webm"}
CHUNK_SIZE = 256 * 1024


def get_ffmpeg_exe() -> str | None:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).exists():
            return exe
    except (ImportError, RuntimeError, OSError):
        return None
    return None


def guess_audio_mime(filename: str, fallback: str | None = None) -> str:
    ext = Path(filename).suffix.lower()
    mapping = {
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".flac": "audio/flac",
        ".m4a": "audio/mp4",
        ".aac": "audio/aac",
        ".ogg": "audio/ogg",
        ".opus": "audio/ogg",
        ".webm": "audio/webm",
    }
    if ext in mapping:
        return mapping[ext]
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or fallback or "application/octet-stream"


def _first_tag(tags: object, keys: list[str]) -> str:
    if not tags or not hasattr(tags, "get"):
        return ""
    for key in keys:
        val = tags.get(key)
        if not val:
            continue
        if isinstance(val, list) and val:
            return str(val[0]).strip()
        text = getattr(val, "text", None)
        if text and isinstance(text, list) and text:
            return str(text[0]).strip()
        return str(val).strip()
    return ""


def probe_audio_metadata(file_path: Path, original_filename: str) -> dict[str, object]:
    """Extract title, artist, album, duration_ms, sample_rate, channels."""
    default_title = Path(original_filename).stem.replace("_", " ").strip() or "Untitled Track"
    meta: dict[str, object] = {
        "title": default_title,
        "artist": "",
        "album": "",
        "duration_ms": 0.0,
        "sample_rate": 44100,
        "channels": 2,
    }

    try:
        audio = MutagenFile(file_path)
        if audio is not None:
            info = getattr(audio, "info", None)
            if info is not None:
                length = getattr(info, "length", 0) or 0
                meta["duration_ms"] = round(float(length) * 1000.0, 1)
                sr = getattr(info, "sample_rate", None)
                if sr:
                    meta["sample_rate"] = int(sr)
                ch = getattr(info, "channels", None)
                if ch:
                    meta["channels"] = int(ch)
            tags = getattr(audio, "tags", None)
            title = _first_tag(tags, ["TIT2", "title", "\xa9nam"])
            artist = _first_tag(tags, ["TPE1", "artist", "\xa9ART"])
            album = _first_tag(tags, ["TALB", "album", "\xa9alb"])
            if title:
                meta["title"] = title
            if artist:
                meta["artist"] = artist
            if album:
                meta["album"] = album
    except (MutagenError, OSError, ValueError) as exc:
        logger.debug("mutagen metadata read failed for %s: %s", file_path, exc)

    if float(meta["duration_ms"]) <= 0:
        ffmpeg = get_ffmpeg_exe()
        if ffmpeg:
            try:
                proc = subprocess.run(
                    [ffmpeg, "-hide_banner", "-i", str(file_path)],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                stderr = proc.stderr
                dur_match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
                if dur_match:
                    h, m, s = dur_match.groups()
                    meta["duration_ms"] = round((int(h) * 3600 + int(m) * 60 + float(s)) * 1000.0, 1)
                sr_match = re.search(r"(\d+)\s*Hz", stderr)
                if sr_match:
                    meta["sample_rate"] = int(sr_match.group(1))
                if "mono" in stderr:
                    meta["channels"] = 1
                elif "stereo" in stderr:
                    meta["channels"] = 2
            except (OSError, subprocess.SubprocessError):
                pass

    return meta


def generate_waveform_peaks(file_path: Path, output_path: Path, num_peaks: int = 240) -> list[float]:
    """Generate normalized waveform peak values [0..1] via ffmpeg mono PCM decode."""
    ffmpeg = get_ffmpeg_exe()
    if not ffmpeg:
        return []

    output_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg,
        "-v",
        "error",
        "-i",
        str(file_path),
        "-ac",
        "1",
        "-ar",
        "4000",
        "-f",
        "s16le",
        "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
        if proc.returncode != 0 or not proc.stdout:
            return []
        samples = array.array("h")
        raw = proc.stdout[: len(proc.stdout) - (len(proc.stdout) % 2)]
        samples.frombytes(raw)
        if not samples:
            return []

        bucket_size = max(1, len(samples) // num_peaks)
        peaks: list[float] = []
        for i in range(0, len(samples), bucket_size):
            chunk = samples[i : i + bucket_size]
            if not chunk:
                continue
            peak = max(abs(s) for s in chunk) / 32768.0
            peaks.append(round(min(1.0, peak), 4))
            if len(peaks) >= num_peaks:
                break

        max_peak = max(peaks) if peaks else 0.0
        if max_peak > 0.01:
            peaks = [round(p / max_peak, 4) for p in peaks]

        output_path.write_text(json.dumps({"peaks": peaks}), encoding="utf-8")
        return peaks
    except (OSError, subprocess.SubprocessError, ValueError):
        return []


def _iter_file_range(file_path: Path, start: int, end: int) -> Iterator[bytes]:
    with file_path.open("rb") as f:
        f.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            chunk = f.read(min(CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


def build_range_response(request: Request, file_path: Path, media_type: str) -> StreamingResponse:
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found")

    file_size = file_path.stat().st_size
    range_header = request.headers.get("range")
    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
    }

    if not range_header:
        headers["Content-Length"] = str(file_size)
        return StreamingResponse(
            _iter_file_range(file_path, 0, max(0, file_size - 1)),
            status_code=200,
            media_type=media_type,
            headers=headers,
        )

    match = re.match(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match:
        raise HTTPException(status_code=416, detail="Invalid Range header")

    start_str, end_str = match.groups()
    if start_str == "" and end_str == "":
        raise HTTPException(status_code=416, detail="Invalid Range bounds")

    if start_str == "":
        suffix = int(end_str)
        start = max(0, file_size - suffix)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str else file_size - 1

    if start >= file_size or end < start:
        raise HTTPException(
            status_code=416,
            detail="Range not satisfiable",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    end = min(end, file_size - 1)
    content_length = end - start + 1
    headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"
    headers["Content-Length"] = str(content_length)

    return StreamingResponse(
        _iter_file_range(file_path, start, end),
        status_code=206,
        media_type=media_type,
        headers=headers,
    )
