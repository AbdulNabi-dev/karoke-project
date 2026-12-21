from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

import aiosqlite
from fastapi import APIRouter, File, HTTPException, Request, UploadFile

from app.config import settings
from app.database import get_db_connection
from app.schemas.library import (
    BatchUploadResponse,
    SongOut,
    SongUpdate,
    UploadItemResult,
)
from app.services.audio_utils import (
    ALLOWED_AUDIO_EXTENSIONS,
    build_range_response,
    generate_waveform_peaks,
    guess_audio_mime,
    probe_audio_metadata,
)

router = APIRouter(prefix="/api/songs", tags=["songs"])


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


async def serialize_song(db: aiosqlite.Connection, row: aiosqlite.Row) -> SongOut:
    song_id = row["id"]
    lcur = await db.execute(
        "SELECT 1 FROM lyrics_versions WHERE song_id = ? AND is_active = 1 LIMIT 1",
        (song_id,),
    )
    has_lyrics = (await lcur.fetchone()) is not None

    return SongOut(
        id=song_id,
        sha256=row["sha256"],
        title=row["title"],
        artist=row["artist"],
        album=row["album"],
        duration_ms=row["duration_ms"],
        sample_rate=row["sample_rate"],
        channels=row["channels"],
        mime_type=row["mime_type"],
        original_filename=row["original_filename"],
        file_size_bytes=row["file_size_bytes"],
        status=row["status"],
        error_message=row["error_message"],
        audio_url=f"/api/songs/{song_id}/audio",
        original_url=f"/api/songs/{song_id}/original",
        waveform_url=f"/api/songs/{song_id}/waveform",
        has_lyrics=has_lyrics,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


async def _ingest_upload(upload: UploadFile) -> UploadItemResult:
    filename = Path(upload.filename or "instrumental.mp3").name
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise ValueError(
            f"Unsupported audio format '{ext or 'unknown'}'. Allowed: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}"
        )

    settings.ensure_directories()
    tmp_path = settings.tmp_dir / f"upload_{uuid.uuid4().hex}{ext}"
    hasher = hashlib.sha256()
    total_bytes = 0

    try:
        with tmp_path.open("wb") as out:
            while True:
                chunk = await upload.read(512 * 1024)
                if not chunk:
                    break
                hasher.update(chunk)
                out.write(chunk)
                total_bytes += len(chunk)
    finally:
        await upload.close()

    if total_bytes == 0:
        tmp_path.unlink(missing_ok=True)
        raise ValueError("Uploaded file is empty")

    sha256 = hasher.hexdigest()

    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM songs WHERE sha256 = ?", (sha256,))
        existing = await cur.fetchone()
        if existing:
            tmp_path.unlink(missing_ok=True)
            song = await serialize_song(db, existing)
            return UploadItemResult(filename=filename, duplicate=True, song=song)

        song_id = uuid.uuid4().hex
        dest_dir = settings.originals_dir / song_id
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest_path = dest_dir / f"instrumental{ext}"
        tmp_path.replace(dest_path)

        meta = probe_audio_metadata(dest_path, filename)
        waveform_path = settings.waveforms_dir / f"{song_id}.json"
        generate_waveform_peaks(dest_path, waveform_path)

        now = _now_iso()
        mime_type = guess_audio_mime(filename, upload.content_type)
        await db.execute(
            """
            INSERT INTO songs (
                id, sha256, title, artist, album, duration_ms, sample_rate, channels,
                mime_type, original_filename, original_path, file_size_bytes,
                status, error_message, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', NULL, ?, ?)
            """,
            (
                song_id,
                sha256,
                meta["title"],
                meta["artist"],
                meta["album"],
                meta["duration_ms"],
                meta["sample_rate"],
                meta["channels"],
                mime_type,
                filename,
                str(dest_path),
                total_bytes,
                now,
                now,
            ),
        )
        await db.commit()

        cur = await db.execute("SELECT * FROM songs WHERE id = ?", (song_id,))
        row = await cur.fetchone()
        assert row is not None
        song = await serialize_song(db, row)
        return UploadItemResult(filename=filename, duplicate=False, song=song)


@router.post("/upload", response_model=BatchUploadResponse, status_code=201)
async def upload_songs(files: Annotated[list[UploadFile], File(...)]) -> BatchUploadResponse:
    if not files:
        raise HTTPException(status_code=400, detail="No files provided")

    uploaded: list[UploadItemResult] = []
    errors: list[dict[str, str]] = []
    for f in files:
        try:
            result = await _ingest_upload(f)
            uploaded.append(result)
        except ValueError as exc:
            errors.append({"filename": f.filename or "unknown", "error": str(exc)})

    if not uploaded and errors:
        raise HTTPException(status_code=400, detail=errors)
    return BatchUploadResponse(uploaded=uploaded, errors=errors)


@router.get("", response_model=list[SongOut])
async def list_songs() -> list[SongOut]:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM songs ORDER BY created_at DESC")
        rows = await cur.fetchall()
        return [await serialize_song(db, r) for r in rows]


@router.get("/{song_id}", response_model=SongOut)
async def get_song(song_id: str) -> SongOut:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM songs WHERE id = ?", (song_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Song not found")
        return await serialize_song(db, row)


@router.patch("/{song_id}", response_model=SongOut)
async def update_song(song_id: str, payload: SongUpdate) -> SongOut:
    updates: list[str] = []
    params: list[object] = []
    if payload.title is not None:
        updates.append("title = ?")
        params.append(payload.title.strip())
    if payload.artist is not None:
        updates.append("artist = ?")
        params.append(payload.artist.strip())
    if payload.album is not None:
        updates.append("album = ?")
        params.append(payload.album.strip())

    async with get_db_connection() as db:
        cur = await db.execute("SELECT * FROM songs WHERE id = ?", (song_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Song not found")

        if updates:
            updates.append("updated_at = ?")
            params.append(_now_iso())
            params.append(song_id)
            await db.execute(f"UPDATE songs SET {', '.join(updates)} WHERE id = ?", params)
            await db.commit()

        cur = await db.execute("SELECT * FROM songs WHERE id = ?", (song_id,))
        updated = await cur.fetchone()
        assert updated is not None
        return await serialize_song(db, updated)


@router.delete("/{song_id}", status_code=204)
async def delete_song(song_id: str) -> None:
    async with get_db_connection() as db:
        cur = await db.execute("SELECT original_path FROM songs WHERE id = ?", (song_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Song not found")

        await db.execute("DELETE FROM songs WHERE id = ?", (song_id,))
        await db.commit()

    orig_path = Path(row["original_path"])
    if orig_path.exists():
        orig_path.unlink(missing_ok=True)
    if orig_path.parent.name == song_id and orig_path.parent.exists():
        try:
            orig_path.parent.rmdir()
        except OSError:
            pass
    (settings.waveforms_dir / f"{song_id}.json").unlink(missing_ok=True)


@router.get("/{song_id}/audio")
@router.get("/{song_id}/original")
async def stream_instrumental(song_id: str, request: Request):
    async with get_db_connection() as db:
        cur = await db.execute("SELECT original_path, mime_type FROM songs WHERE id = ?", (song_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Song not found")
    return build_range_response(request, Path(row["original_path"]), row["mime_type"])


@router.get("/{song_id}/waveform")
async def get_waveform(song_id: str) -> dict[str, object]:
    waveform_path = settings.waveforms_dir / f"{song_id}.json"
    if waveform_path.exists():
        return json.loads(waveform_path.read_text(encoding="utf-8"))

    async with get_db_connection() as db:
        cur = await db.execute("SELECT original_path FROM songs WHERE id = ?", (song_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Song not found")

    peaks = generate_waveform_peaks(Path(row["original_path"]), waveform_path)
    return {"peaks": peaks}
