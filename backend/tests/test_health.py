from __future__ import annotations

import httpx
import pytest

from app.config import settings
from app.database import init_db
from app.main import create_app


@pytest.mark.asyncio
async def test_health_and_capabilities(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "storage_dir", tmp_path / "storage")
    settings.ensure_directories()
    await init_db(settings.db_path)

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        health_res = await client.get("/api/system/health")
        assert health_res.status_code == 200
        data = health_res.json()
        assert data["status"] == "ok"
        assert data["mode"] == "instrumental-sync"

        cap_res = await client.get("/api/system/capabilities")
        assert cap_res.status_code == 200
        cap = cap_res.json()
        assert cap["mode"] == "instrumental-sync"
        assert cap["offline_ready"] is True
        assert "ffmpeg_available" in cap
        assert "ai" not in cap
        assert "apple_music_note" in cap
