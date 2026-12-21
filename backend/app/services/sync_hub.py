from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket


def server_now_ms() -> float:
    return round(time.time() * 1000.0, 2)


@dataclass
class SessionPlaybackState:
    session_id: str
    song_id: str | None = None
    playing: bool = False
    pos_ms: float = 0.0
    anchor_server_ts_ms: float = field(default_factory=server_now_ms)
    rate: float = 1.0
    volume: float = 1.0
    seq: int = 0

    def current_pos_ms(self, now_ms: float | None = None) -> float:
        if not self.playing:
            return max(0.0, self.pos_ms)
        ref = server_now_ms() if now_ms is None else now_ms
        elapsed = max(0.0, ref - self.anchor_server_ts_ms)
        return max(0.0, self.pos_ms + elapsed * self.rate)

    def to_playback_message(self) -> dict[str, Any]:
        return {
            "type": "PLAYBACK_STATE",
            "session_id": self.session_id,
            "song_id": self.song_id,
            "playing": self.playing,
            "pos_ms": round(self.pos_ms, 1),
            "server_ts_ms": self.anchor_server_ts_ms,
            "rate": self.rate,
            "volume": self.volume,
            "seq": self.seq,
        }


@dataclass
class ClientConnection:
    websocket: WebSocket
    role: str  # "host" or "mobile"
    client_id: str


class SyncHub:
    """Authoritative in-memory instrumental playback clock and WebSocket broadcaster."""

    def __init__(self) -> None:
        self._sessions: dict[str, SessionPlaybackState] = {}
        self._session_clients: dict[str, list[ClientConnection]] = {}
        self._event_clients: list[WebSocket] = []
        self._lock = asyncio.Lock()

    def get_or_create_state(self, session_id: str) -> SessionPlaybackState:
        state = self._sessions.get(session_id)
        if state is None:
            state = SessionPlaybackState(session_id=session_id)
            self._sessions[session_id] = state
        return state

    def connected_counts(self, session_id: str) -> dict[str, int]:
        clients = self._session_clients.get(session_id, [])
        return {
            "total": len(clients),
            "hosts": sum(1 for c in clients if c.role == "host"),
            "mobiles": sum(1 for c in clients if c.role == "mobile"),
        }

    async def register_session_client(self, session_id: str, conn: ClientConnection) -> SessionPlaybackState:
        async with self._lock:
            state = self.get_or_create_state(session_id)
            self._session_clients.setdefault(session_id, []).append(conn)
        return state

    async def unregister_session_client(self, session_id: str, websocket: WebSocket) -> None:
        async with self._lock:
            clients = self._session_clients.get(session_id, [])
            self._session_clients[session_id] = [c for c in clients if c.websocket is not websocket]
        await self.broadcast_device_count(session_id)

    async def register_event_client(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._event_clients.append(websocket)

    async def unregister_event_client(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._event_clients = [ws for ws in self._event_clients if ws is not websocket]

    async def apply_control_update(self, session_id: str, payload: dict[str, Any]) -> tuple[SessionPlaybackState, bool]:
        """Apply authoritative host update. Returns (state, song_changed)."""
        now = server_now_ms()
        song_changed = False
        event_kind = payload.get("event")

        async with self._lock:
            state = self.get_or_create_state(session_id)
            if "song_id" in payload and payload["song_id"] != state.song_id:
                state.song_id = payload["song_id"]
                song_changed = True

            if "rate" in payload and isinstance(payload["rate"], (int, float)):
                state.rate = max(0.5, min(2.0, round(float(payload["rate"]), 2)))

            if "volume" in payload and isinstance(payload["volume"], (int, float)):
                state.volume = max(0.0, min(1.5, round(float(payload["volume"]), 2)))

            if "pos_ms" in payload and isinstance(payload["pos_ms"], (int, float)):
                state.pos_ms = max(0.0, float(payload["pos_ms"]))
            else:
                state.pos_ms = state.current_pos_ms(now)

            if "playing" in payload:
                state.playing = bool(payload["playing"])

            state.anchor_server_ts_ms = now
            state.seq += 1

        msg = state.to_playback_message()
        if event_kind == "seek":
            msg["seek"] = True
        await self.broadcast_session(session_id, msg)
        return state, song_changed

    async def broadcast_device_count(self, session_id: str) -> None:
        await self.broadcast_session(
            session_id,
            {
                "type": "DEVICE_LIST",
                "session_id": session_id,
                **self.connected_counts(session_id),
            },
        )

    async def broadcast_lyrics_updated(self, song_id: str, lyrics_payload: dict[str, Any] | None = None) -> None:
        msg: dict[str, Any] = {
            "type": "LYRICS_UPDATED",
            "song_id": song_id,
            "server_ts_ms": server_now_ms(),
        }
        if lyrics_payload is not None:
            msg["lyrics"] = lyrics_payload
        for sid, state in list(self._sessions.items()):
            if state.song_id == song_id:
                await self.broadcast_session(sid, msg)
        await self.broadcast_event(msg)

    async def broadcast_session(self, session_id: str, message: dict[str, Any]) -> None:
        clients = list(self._session_clients.get(session_id, []))
        dead: list[WebSocket] = []
        for conn in clients:
            try:
                await conn.websocket.send_json(message)
            except Exception:  # noqa: BLE001 - drop closed/broken peer sockets gracefully
                dead.append(conn.websocket)
        if dead:
            async with self._lock:
                self._session_clients[session_id] = [
                    c for c in self._session_clients.get(session_id, []) if c.websocket not in dead
                ]

    async def broadcast_event(self, message: dict[str, Any]) -> None:
        clients = list(self._event_clients)
        dead: list[WebSocket] = []
        for ws in clients:
            try:
                await ws.send_json(message)
            except Exception:  # noqa: BLE001 - drop closed/broken peer sockets gracefully
                dead.append(ws)
        if dead:
            async with self._lock:
                self._event_clients = [ws for ws in self._event_clients if ws not in dead]


sync_hub = SyncHub()
