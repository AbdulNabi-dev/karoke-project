from __future__ import annotations

import uuid
from datetime import UTC, datetime

import aiosqlite
from fastapi import APIRouter, HTTPException

from app.api.songs import serialize_song
from app.database import get_db_connection
from app.schemas.library import (
    PlaylistCreate,
    PlaylistItemsUpdate,
    PlaylistOut,
    PlaylistUpdate,
)

router = APIRouter(prefix="/api/playlists", tags=["playlists"])


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


async def _serialize_playlist(db: aiosqlite.Connection, row: aiosqlite.Row, include_songs: bool = True) -> PlaylistOut:
    playlist_id = row["id"]
    cur = await db.execute(
        """
        SELECT s.* FROM playlist_items pi
        JOIN songs s ON s.id = pi.song_id
        WHERE pi.playlist_id = ?
        ORDER BY pi.position ASC
        """,
        (playlist_id,),
    )
    song_rows = await cur.fetchall()
    songs = [await serialize_song(db, s) for s in song_rows] if include_songs else []
    return PlaylistOut(
        id=playlist_id,
        name=row["name"],
        description=row["description"],
        song_count=len(song_rows),
        songs=songs,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


@router.get("", response_model=list[PlaylistOut])
async def list_playlists() -> list[PlaylistOut]:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM playlists ORDER BY updated_at DESC")
        rows = await cur.fetchall()
        return [await _serialize_playlist(db, r) for r in rows]


@router.post("", response_model=PlaylistOut, status_code=201)
async def create_playlist(payload: PlaylistCreate) -> PlaylistOut:
    playlist_id = uuid.uuid4().hex
    now = _now_iso()
    async with get_db_connection() as db:
        await db.execute(
            "INSERT INTO playlists (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (playlist_id, payload.name.strip(), payload.description.strip(), now, now),
        )
        await db.commit()
        cur = await db.execute("SELECT * FROM playlists WHERE id = ?", (playlist_id,))
        row = await cur.fetchone()
        assert row is not None
        return await _serialize_playlist(db, row)


@router.get("/{playlist_id}", response_model=PlaylistOut)
async def get_playlist(playlist_id: str) -> PlaylistOut:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM playlists WHERE id = ?", (playlist_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Playlist not found")
        return await _serialize_playlist(db, row)


@router.patch("/{playlist_id}", response_model=PlaylistOut)
async def update_playlist(playlist_id: str, payload: PlaylistUpdate) -> PlaylistOut:
    updates: list[str] = []
    params: list[object] = []
    if payload.name is not None:
        updates.append("name = ?")
        params.append(payload.name.strip())
    if payload.description is not None:
        updates.append("description = ?")
        params.append(payload.description.strip())

    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM playlists WHERE id = ?", (playlist_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Playlist not found")

        if updates:
            updates.append("updated_at = ?")
            params.append(_now_iso())
            params.append(playlist_id)
            await db.execute(f"UPDATE playlists SET {', '.join(updates)} WHERE id = ?", params)
            await db.commit()

        cur = await db.execute("SELECT * FROM playlists WHERE id = ?", (playlist_id,))
        updated = await cur.fetchone()
        assert updated is not None
        return await _serialize_playlist(db, updated)


@router.put("/{playlist_id}/items", response_model=PlaylistOut)
async def set_playlist_items(playlist_id: str, payload: PlaylistItemsUpdate) -> PlaylistOut:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM playlists WHERE id = ?", (playlist_id,))
        if not await cur.fetchone():
            raise HTTPException(status_code=404, detail="Playlist not found")

        # Validate all song IDs exist
        for song_id in payload.song_ids:
            scur = await db.execute("SELECT 1 FROM songs WHERE id = ?", (song_id,))
            if not await scur.fetchone():
                raise HTTPException(status_code=404, detail=f"Song '{song_id}' not found")

        await db.execute("DELETE FROM playlist_items WHERE playlist_id = ?", (playlist_id,))
        for idx, song_id in enumerate(payload.song_ids):
            await db.execute(
                "INSERT INTO playlist_items (id, playlist_id, song_id, position) VALUES (?, ?, ?, ?)",
                (uuid.uuid4().hex, playlist_id, song_id, idx),
            )
        await db.execute("UPDATE playlists SET updated_at = ? WHERE id = ?", (_now_iso(), playlist_id))
        await db.commit()

        cur = await db.execute("SELECT * FROM playlists WHERE id = ?", (playlist_id,))
        updated = await cur.fetchone()
        assert updated is not None
        return await _serialize_playlist(db, updated)


@router.delete("/{playlist_id}", status_code=204)
async def delete_playlist(playlist_id: str) -> None:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT 1 FROM playlists WHERE id = ?", (playlist_id,))
        if not await cur.fetchone():
            raise HTTPException(status_code=404, detail="Playlist not found")
        await db.execute("DELETE FROM playlists WHERE id = ?", (playlist_id,))
        await db.commit()
