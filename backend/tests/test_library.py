from __future__ import annotations

import io
import math
import struct
import wave

import httpx
import pytest

from app.config import settings
from app.database import init_db
from app.main import create_app


def _make_wav_bytes(duration_sec: float = 0.6, sample_rate: int = 16000, freq: float = 440.0) -> bytes:
    buf = io.BytesIO()
    num_frames = int(duration_sec * sample_rate)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_frames):
            val = int(12000 * math.sin(2.0 * math.pi * freq * i / sample_rate))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


@pytest.mark.asyncio
async def test_upload_dedup_range_and_playlists(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "storage_dir", tmp_path / "storage")
    settings.ensure_directories()
    await init_db(settings.db_path)

    app = create_app()
    transport = httpx.ASGITransport(app=app)

    wav1 = _make_wav_bytes(duration_sec=0.5, freq=440.0)
    wav2 = _make_wav_bytes(duration_sec=0.5, freq=523.25)

    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # Multi upload
        res = await client.post(
            "/api/songs/upload",
            files=[
                ("files", ("track_one.wav", wav1, "audio/wav")),
                ("files", ("track_two.wav", wav2, "audio/wav")),
                ("files", ("bad.txt", b"not audio", "text/plain")),
            ],
        )
        assert res.status_code == 201
        body = res.json()
        assert len(body["uploaded"]) == 2
        assert len(body["errors"]) == 1
        assert body["uploaded"][0]["duplicate"] is False

        song1 = body["uploaded"][0]["song"]
        song2 = body["uploaded"][1]["song"]
        assert song1["duration_ms"] > 400

        # Duplicate detection
        dup_res = await client.post(
            "/api/songs/upload",
            files=[("files", ("track_one_copy.wav", wav1, "audio/wav"))],
        )
        assert dup_res.status_code == 201
        assert dup_res.json()["uploaded"][0]["duplicate"] is True
        assert dup_res.json()["uploaded"][0]["song"]["id"] == song1["id"]

        # Range streaming
        range_res = await client.get(
            song1["original_url"],
            headers={"Range": "bytes=0-99"},
        )
        assert range_res.status_code == 206
        assert len(range_res.content) == 100
        assert range_res.headers["content-range"].startswith("bytes 0-99/")

        # Waveform peaks
        wf_res = await client.get(song1["waveform_url"])
        assert wf_res.status_code == 200
        assert "peaks" in wf_res.json()

        # Metadata update
        patch_res = await client.patch(
            f"/api/songs/{song1['id']}",
            json={"title": "My Karaoke Track", "artist": "Test Artist"},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["title"] == "My Karaoke Track"
        assert patch_res.json()["artist"] == "Test Artist"

        # Playlists CRUD & reorder
        pl_res = await client.post(
            "/api/playlists",
            json={"name": "Friday Night", "description": "Warmup set"},
        )
        assert pl_res.status_code == 201
        pl = pl_res.json()

        set_res = await client.put(
            f"/api/playlists/{pl['id']}/items",
            json={"song_ids": [song2["id"], song1["id"]]},
        )
        assert set_res.status_code == 200
        assert [s["id"] for s in set_res.json()["songs"]] == [song2["id"], song1["id"]]

        # Delete song1 removes it from playlist cleanly via cascade
        del_res = await client.delete(f"/api/songs/{song1['id']}")
        assert del_res.status_code == 204
        pl_after = (await client.get(f"/api/playlists/{pl['id']}")).json()
        assert [s["id"] for s in pl_after["songs"]] == [song2["id"]]

        # Delete playlist
        assert (await client.delete(f"/api/playlists/{pl['id']}")).status_code == 204
        assert (await client.get("/api/playlists")).json() == []
