from __future__ import annotations

import asyncio
import io
import math
import struct
import wave

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.database import init_db
from app.main import create_app
from app.services.lrc_parser import parse_lyrics_content
from app.services.sync_hub import SessionPlaybackState


def _make_wav_bytes() -> bytes:
    buf = io.BytesIO()
    sr = 16000
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(int(sr * 0.4)):
            frames.extend(struct.pack("<h", int(10000 * math.sin(2 * math.pi * 440 * i / sr))))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def test_lrc_and_enhanced_lrc_parser() -> None:
    lrc = """
[ar:Demo Artist]
[ti:Demo Track]
[00:05.00]<00:05.00>Hello <00:05.60>karaoke <00:06.40>world
[00:09.50]Second plain line
"""
    source, lines = parse_lyrics_content(lrc, "auto")
    assert source == "imported_lrc"
    assert len(lines) == 2
    assert lines[0].start_ms == 5000.0
    assert [w.word for w in lines[0].words] == ["Hello", "karaoke", "world"]
    assert lines[0].words[1].start_ms == 5600.0
    assert lines[1].text == "Second plain line"
    assert len(lines[1].words) == 3


def test_json_lyrics_parser() -> None:
    raw = """
{
  "lines": [
    {
      "text": "Sing along",
      "start_ms": 1000,
      "end_ms": 3000,
      "words": [
        {"word": "Sing", "start_ms": 1000, "end_ms": 1800},
        {"word": "along", "start_ms": 1800, "end_ms": 3000}
      ]
    }
  ]
}
"""
    source, lines = parse_lyrics_content(raw, "auto")
    assert source == "imported_json"
    assert len(lines) == 1
    assert lines[0].words[1].word == "along"


def test_playback_clock_respects_rate() -> None:
    state = SessionPlaybackState(
        session_id="s1",
        song_id="song1",
        playing=True,
        pos_ms=1000.0,
        anchor_server_ts_ms=5000.0,
        rate=1.5,
    )
    # 2000ms wall-clock elapsed at 1.5x speed = 3000ms song advance
    assert state.current_pos_ms(now_ms=7000.0) == 4000.0
    state.playing = False
    assert state.current_pos_ms(now_ms=9000.0) == 1000.0


@pytest.mark.asyncio
async def test_lyrics_import_api_and_audio_stream(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "storage_dir", tmp_path / "storage")
    settings.ensure_directories()
    await init_db(settings.db_path)

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        up = await client.post(
            "/api/songs/upload",
            files=[("files", ("backing.wav", _make_wav_bytes(), "audio/wav"))],
        )
        assert up.status_code == 201
        song = up.json()["uploaded"][0]["song"]
        assert song["status"] == "ready"
        song_id = song["id"]

        # Stream via /audio alias
        audio_res = await client.get(song["audio_url"], headers={"Range": "bytes=0-63"})
        assert audio_res.status_code == 206
        assert len(audio_res.content) == 64

        # Import enhanced LRC
        imp = await client.post(
            f"/api/songs/{song_id}/lyrics/import",
            json={
                "format": "lrc",
                "language": "en",
                "content": "[00:01.00]<00:01.00>One <00:01.50>two\n[00:03.00]Three four",
            },
        )
        assert imp.status_code == 200
        doc = imp.json()
        assert doc["source"] == "imported_lrc"
        assert len(doc["lines"]) == 2
        assert doc["lines"][0]["words"][1]["start_ms"] == 1500.0


def test_qr_session_websocket_sync_and_lyrics_distribution(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "storage_dir", tmp_path / "storage")
    settings.ensure_directories()
    asyncio.run(init_db(settings.db_path))

    app = create_app()
    with TestClient(app) as client:
        up = client.post(
            "/api/songs/upload",
            files=[("files", ("instrumental.wav", _make_wav_bytes(), "audio/wav"))],
        )
        song_id = up.json()["uploaded"][0]["song"]["id"]

        # Import timestamped lyrics before pairing
        imp = client.post(
            f"/api/songs/{song_id}/lyrics/import",
            json={
                "format": "lrc",
                "language": "en",
                "content": "[00:02.00]<00:02.00>First <00:02.70>word\n[00:05.00]Next line",
            },
        )
        assert imp.status_code == 200

        sess_res = client.post("/api/sessions", json={"active_song_id": song_id})
        assert sess_res.status_code == 201
        sess = sess_res.json()

        qr_res = client.get(sess["qr_url"])
        assert qr_res.status_code == 200
        assert qr_res.headers["content-type"] == "image/png"
        assert qr_res.content[:4] == b"\x89PNG"

        def recv_type(ws, expected: str):
            for _ in range(12):
                msg = ws.receive_json()
                if msg.get("type") == expected:
                    return msg
            raise AssertionError(f"Did not receive {expected}")

        with (
            client.websocket_connect(f"/ws/session/{sess['id']}?token={sess['token']}&role=host") as host_ws,
            client.websocket_connect(f"/ws/session/{sess['id']}?token={sess['token']}&role=mobile") as mobile_ws,
        ):
            host_snap = host_ws.receive_json()
            assert host_snap["type"] == "SESSION_SNAPSHOT"
            assert host_snap["role"] == "host"

            mobile_snap = mobile_ws.receive_json()
            assert mobile_snap["type"] == "SESSION_SNAPSHOT"
            assert mobile_snap["role"] == "mobile"
            # Mobile immediately gets word-level lyrics timing inside snapshot
            assert mobile_snap["lyrics"]["lines"][0]["words"][0]["word"] == "First"

            # NTP ping/pong
            mobile_ws.send_json({"type": "SYNC_PING", "client_send_ms": 1234.5})
            pong = recv_type(mobile_ws, "SYNC_PONG")
            assert pong["client_send_ms"] == 1234.5

            # Mobile cannot send CONTROL_UPDATE
            mobile_ws.send_json({"type": "CONTROL_UPDATE", "playing": True, "pos_ms": 999})
            err = recv_type(mobile_ws, "ERROR")
            assert "host" in err["message"].lower()

            # Host sends play + seek + playback speed + volume
            host_ws.send_json(
                {
                    "type": "CONTROL_UPDATE",
                    "playing": True,
                    "pos_ms": 12500,
                    "rate": 1.25,
                    "volume": 0.85,
                    "event": "seek",
                }
            )
            pb = recv_type(mobile_ws, "PLAYBACK_STATE")
            assert pb["playing"] is True
            assert pb["pos_ms"] == 12500.0
            assert pb["rate"] == 1.25
            assert pb["volume"] == 0.85
            assert pb["seek"] is True

            # Updating lyrics pushes word-level payload live over WS
            upd = client.put(
                f"/api/songs/{song_id}/lyrics",
                json={
                    "language": "en",
                    "lines": [
                        {
                            "line_index": 0,
                            "text": "Updated lyrics live",
                            "start_ms": 1000,
                            "end_ms": 4000,
                            "words": [],
                        }
                    ],
                },
            )
            assert upd.status_code == 200
            lyr_evt = recv_type(mobile_ws, "LYRICS_UPDATED")
            assert lyr_evt["lyrics"]["lines"][0]["text"] == "Updated lyrics live"

        assert client.post(f"/api/sessions/{sess['id']}/revoke").status_code == 204
