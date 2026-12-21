from __future__ import annotations

import ipaddress
import platform
import re
import shutil
import socket
import subprocess
from datetime import UTC, datetime

from fastapi import APIRouter

from app.config import settings
from app.services.audio_utils import get_ffmpeg_exe

router = APIRouter(prefix="/api/system", tags=["system"])


def _is_private_lan_ipv4(addr: str) -> bool:
    try:
        ip = ipaddress.ip_address(addr)
        return isinstance(ip, ipaddress.IPv4Address) and ip.is_private and not ip.is_loopback and not ip.is_link_local
    except ValueError:
        return False


def _detect_lan_ip() -> str | None:
    if settings.lan_ip_override.strip():
        return settings.lan_ip_override.strip()

    # 1. Preferred OS routing lookup
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            ip = s.getsockname()[0]
            if _is_private_lan_ipv4(ip):
                return ip
    except OSError:
        pass

    # 2. macOS ipconfig lookup (suppress stderr when sandboxed)
    for iface in ("en0", "en1"):
        try:
            out = subprocess.check_output(
                ["ipconfig", "getifaddr", iface],
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=2,
            ).strip()
            if _is_private_lan_ipv4(out):
                return out
        except (OSError, subprocess.SubprocessError):
            pass

    # 3. Portable ifconfig fallback (works even if ipconfig Mach port is unavailable)
    try:
        out = subprocess.check_output(["ifconfig"], stderr=subprocess.DEVNULL, text=True, timeout=2)
        current_iface = ""
        candidates: list[tuple[str, str]] = []
        for line in out.splitlines():
            if line and not line[0].isspace():
                current_iface = line.split(":", 1)[0]
                continue
            match = re.search(r"\binet\s+(\d+\.\d+\.\d+\.\d+)\b", line)
            if match:
                ip = match.group(1)
                if _is_private_lan_ipv4(ip):
                    candidates.append((current_iface, ip))
        # Prefer Wi-Fi (en0), then other en* interfaces, then any private IPv4
        for prefix in ("en0", "en"):
            for iface, ip in candidates:
                if iface == prefix or (prefix == "en" and iface.startswith("en")):
                    return ip
        if candidates:
            return candidates[0][1]
    except (OSError, subprocess.SubprocessError):
        pass

    return None


@router.get("/health")
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "synckaraoke-backend",
        "version": "0.2.0",
        "mode": "instrumental-sync",
        "timestamp": datetime.now(UTC).isoformat(),
    }


@router.get("/capabilities")
async def capabilities() -> dict[str, object]:
    ffmpeg_path = get_ffmpeg_exe()
    ffprobe_path = shutil.which("ffprobe")
    usage = shutil.disk_usage(settings.resolved_storage_dir)

    return {
        "platform": platform.platform(),
        "machine": platform.machine(),
        "python_version": platform.python_version(),
        "mode": "instrumental-sync",
        "ffmpeg_available": ffmpeg_path is not None,
        "ffmpeg_path": ffmpeg_path,
        "ffprobe_available": ffprobe_path is not None,
        "lan_ip": _detect_lan_ip(),
        "disk_free_gb": round(usage.free / (1024**3), 2),
        "storage_dir": str(settings.resolved_storage_dir),
        "offline_ready": True,
        "apple_music_note": "Apple Music remains a separate macOS app. Upload your own prepared instrumental files and licensed/user-supplied timestamped lyrics.",
    }
