from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import lyrics, playlists, sessions, songs, system, ws
from app.config import settings
from app.database import init_db


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings.ensure_directories()
    await init_db()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="SyncKaraoke AI API",
        version="0.2.0",
        description="Instrumental playback library, timestamped lyrics, QR pairing, and real-time WebSocket sync.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$",
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(system.router)
    app.include_router(songs.router)
    app.include_router(playlists.router)
    app.include_router(lyrics.router)
    app.include_router(sessions.router)
    app.include_router(ws.router)
    return app


app = create_app()
