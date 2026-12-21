from __future__ import annotations

import io
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import qrcode
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from app.api.system import _detect_lan_ip
from app.config import settings
from app.database import get_db_connection
from app.schemas.lyrics import SessionCreateRequest, SessionOut
from app.services.sync_hub import sync_hub

router = APIRouter(prefix="/api/sessions", tags=["sessions"])


def _build_join_url(session_id: str, token: str, request: Request | None = None) -> tuple[str, str | None]:
    lan_ip = _detect_lan_ip()
    host = lan_ip
    if not host and request is not None:
        host = request.url.hostname or "127.0.0.1"
    host = host or "127.0.0.1"
    join_url = f"http://{host}:{settings.frontend_port}/mobile?session={session_id}&token={token}"
    return join_url, lan_ip


def _to_session_out(row: dict[str, object], request: Request | None = None) -> SessionOut:
    sid = str(row["id"])
    token = str(row["token"])
    join_url, lan_ip = _build_join_url(sid, token, request)
    return SessionOut(
        id=sid,
        token=token,
        join_url=join_url,
        qr_url=f"/api/sessions/{sid}/qr",
        lan_ip=lan_ip,
        active_song_id=str(row["active_song_id"]) if row.get("active_song_id") else None,
        is_active=bool(row["is_active"]),
        created_at=str(row["created_at"]),
        expires_at=str(row["expires_at"]),
    )


@router.post("", response_model=SessionOut, status_code=201)
async def create_session(request: Request, payload: SessionCreateRequest | None = None) -> SessionOut:
    req = payload or SessionCreateRequest()
    session_id = uuid.uuid4().hex[:12]
    token = secrets.token_urlsafe(16)
    now = datetime.now(UTC)
    expires = now + timedelta(hours=req.ttl_hours)

    async with get_db_connection() as db:
        await db.execute(
            """
            INSERT INTO pairing_sessions (id, token, active_song_id, is_active, created_at, expires_at)
            VALUES (?, ?, ?, 1, ?, ?)
            """,
            (session_id, token, req.active_song_id, now.isoformat(), expires.isoformat()),
        )
        await db.commit()
        cur = await db.execute("SELECT * FROM pairing_sessions WHERE id = ?", (session_id,))
        row = await cur.fetchone()
        assert row is not None

    if req.active_song_id:
        await sync_hub.apply_control_update(session_id, {"song_id": req.active_song_id, "playing": False, "pos_ms": 0.0})

    return _to_session_out(dict(row), request)


@router.get("", response_model=list[SessionOut])
async def list_sessions(request: Request) -> list[SessionOut]:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM pairing_sessions WHERE is_active = 1 ORDER BY created_at DESC LIMIT 20")
        rows = await cur.fetchall()
    return [_to_session_out(dict(r), request) for r in rows]


@router.get("/{session_id}", response_model=SessionOut)
async def get_session(session_id: str, request: Request) -> SessionOut:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM pairing_sessions WHERE id = ?", (session_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Session not found")
    return _to_session_out(dict(row), request)


@router.get("/{session_id}/qr")
async def get_session_qr(session_id: str, request: Request) -> Response:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM pairing_sessions WHERE id = ? AND is_active = 1", (session_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Active session not found")

    join_url, _ = _build_join_url(row["id"], row["token"], request)
    img = qrcode.make(join_url)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png", headers={"Cache-Control": "no-store"})


@router.post("/{session_id}/revoke", status_code=204)
async def revoke_session(session_id: str) -> None:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT 1 FROM pairing_sessions WHERE id = ?", (session_id,))
        if not await cur.fetchone():
            raise HTTPException(status_code=404, detail="Session not found")
        await db.execute("UPDATE pairing_sessions SET is_active = 0 WHERE id = ?", (session_id,))
        await db.commit()
