from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.api.lyrics import fetch_active_lyrics_optional
from app.database import get_db_connection
from app.services.sync_hub import ClientConnection, server_now_ms, sync_hub

router = APIRouter(tags=["websocket"])


async def _validate_session_token(session_id: str, token: str | None) -> bool:
    async with get_db_connection() as db:
        cur = await db.execute(
            "SELECT token, is_active, expires_at FROM pairing_sessions WHERE id = ?",
            (session_id,),
        )
        row = await cur.fetchone()
        if not row or not row["is_active"]:
            return False
        if token != row["token"]:
            return False
        try:
            expires = datetime.fromisoformat(row["expires_at"])
            if expires.tzinfo is None:
                expires = expires.replace(tzinfo=UTC)
            if datetime.now(UTC) > expires:
                return False
        except ValueError:
            return False
        return True


@router.websocket("/ws/events")
async def events_ws(websocket: WebSocket) -> None:
    """Broadcast channel for library and lyrics update events."""
    await websocket.accept()
    await sync_hub.register_event_client(websocket)
    try:
        while True:
            msg = await websocket.receive_json()
            if msg.get("type") == "SYNC_PING":
                await websocket.send_json(
                    {
                        "type": "SYNC_PONG",
                        "client_send_ms": msg.get("client_send_ms"),
                        "server_ts_ms": server_now_ms(),
                    }
                )
    except WebSocketDisconnect:
        pass
    finally:
        await sync_hub.unregister_event_client(websocket)


@router.websocket("/ws/session/{session_id}")
async def session_ws(websocket: WebSocket, session_id: str) -> None:
    """Dual-device instrumental clock & word-level lyrics sync channel.

    Query params:
      - token: pairing session token (required)
      - role: 'host' (MacBook controller) or 'mobile' (read-only lyrics display)
    """
    token = websocket.query_params.get("token")
    requested_role = websocket.query_params.get("role", "mobile")
    client_host = websocket.client.host if websocket.client else ""
    is_local_host = client_host in {"127.0.0.1", "::1", "localhost", "testclient"}
    role = "host" if (requested_role == "host" and is_local_host) else "mobile"

    valid = await _validate_session_token(session_id, token)
    if not valid:
        await websocket.close(code=4401, reason="Invalid or expired session token")
        return

    await websocket.accept()
    state_preview = sync_hub.get_or_create_state(session_id)
    active_lyrics = None
    if state_preview.song_id:
        doc = await fetch_active_lyrics_optional(state_preview.song_id)
        if doc is not None:
            active_lyrics = doc.model_dump()

    conn = ClientConnection(websocket=websocket, role=role, client_id=uuid.uuid4().hex[:8])
    state = await sync_hub.register_session_client(session_id, conn)

    await websocket.send_json(
        {
            "type": "SESSION_SNAPSHOT",
            "session_id": session_id,
            "role": role,
            "client_id": conn.client_id,
            "server_ts_ms": server_now_ms(),
            "playback": state.to_playback_message(),
            "lyrics": active_lyrics,
            "devices": sync_hub.connected_counts(session_id),
        }
    )
    await sync_hub.broadcast_device_count(session_id)

    try:
        while True:
            msg = await websocket.receive_json()
            msg_type = msg.get("type")

            if msg_type == "SYNC_PING":
                await websocket.send_json(
                    {
                        "type": "SYNC_PONG",
                        "client_send_ms": msg.get("client_send_ms"),
                        "server_ts_ms": server_now_ms(),
                    }
                )
            elif msg_type == "REQUEST_RESYNC":
                current = sync_hub.get_or_create_state(session_id)
                await websocket.send_json(current.to_playback_message())
                if current.song_id:
                    doc = await fetch_active_lyrics_optional(current.song_id)
                    if doc is not None:
                        await websocket.send_json(
                            {
                                "type": "LYRICS_DATA",
                                "song_id": current.song_id,
                                "lyrics": doc.model_dump(),
                                "server_ts_ms": server_now_ms(),
                            }
                        )
            elif msg_type == "CONTROL_UPDATE":
                if role != "host":
                    await websocket.send_json({"type": "ERROR", "message": "Only host can control playback"})
                    continue
                updated, song_changed = await sync_hub.apply_control_update(session_id, msg)
                if song_changed and updated.song_id:
                    async with get_db_connection() as db:
                        await db.execute(
                            "UPDATE pairing_sessions SET active_song_id = ? WHERE id = ?",
                            (updated.song_id, session_id),
                        )
                        await db.commit()
                    doc = await fetch_active_lyrics_optional(updated.song_id)
                    await sync_hub.broadcast_session(
                        session_id,
                        {
                            "type": "LYRICS_DATA",
                            "song_id": updated.song_id,
                            "lyrics": doc.model_dump() if doc is not None else None,
                            "server_ts_ms": server_now_ms(),
                        },
                    )
    except WebSocketDisconnect:
        pass
    finally:
        await sync_hub.unregister_session_client(session_id, websocket)
