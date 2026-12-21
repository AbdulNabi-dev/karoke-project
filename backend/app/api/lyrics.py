from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException

from app.database import get_db_connection
from app.schemas.lyrics import (
    LyricLineIn,
    LyricLineOut,
    LyricsDocumentOut,
    LyricsImportRequest,
    LyricsSaveRequest,
    LyricWordIn,
    LyricWordOut,
)
from app.services.lrc_parser import parse_lyrics_content
from app.services.sync_hub import sync_hub

router = APIRouter(prefix="/api/songs", tags=["lyrics"])


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _ensure_words(line: LyricLineIn) -> list[LyricWordIn]:
    if line.words:
        return sorted(line.words, key=lambda w: w.word_index)
    tokens = line.text.strip().split()
    if not tokens:
        return []
    span = max(100.0, line.end_ms - line.start_ms)
    step = span / len(tokens)
    return [
        LyricWordIn(
            word_index=i,
            word=tok,
            start_ms=round(line.start_ms + i * step, 1),
            end_ms=round(line.start_ms + (i + 1) * step, 1),
            confidence=None,
        )
        for i, tok in enumerate(tokens)
    ]


async def save_lyrics_version(
    song_id: str,
    lines: list[LyricLineIn],
    source: str,
    language: str,
) -> LyricsDocumentOut:
    version_id = uuid.uuid4().hex
    now = _now_iso()

    async with get_db_connection() as db:
        await db.execute("UPDATE lyrics_versions SET is_active = 0 WHERE song_id = ?", (song_id,))
        await db.execute(
            """
            INSERT INTO lyrics_versions (id, song_id, source, language, is_active, created_at)
            VALUES (?, ?, ?, ?, 1, ?)
            """,
            (version_id, song_id, source, language, now),
        )
        for idx, line in enumerate(sorted(lines, key=lambda item: item.line_index)):
            line_id = uuid.uuid4().hex
            words = _ensure_words(line)
            start_ms = line.start_ms
            end_ms = max(start_ms, line.end_ms)
            await db.execute(
                """
                INSERT INTO lyric_lines (id, lyrics_version_id, line_index, text, start_ms, end_ms)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (line_id, version_id, idx, line.text.strip(), start_ms, end_ms),
            )
            for w_idx, w in enumerate(words):
                await db.execute(
                    """
                    INSERT INTO lyric_words (id, line_id, word_index, word, start_ms, end_ms, confidence)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uuid.uuid4().hex,
                        line_id,
                        w_idx,
                        w.word.strip(),
                        w.start_ms,
                        max(w.start_ms, w.end_ms),
                        w.confidence,
                    ),
                )
        await db.execute("UPDATE songs SET updated_at = ? WHERE id = ?", (now, song_id))
        await db.commit()

    doc = await fetch_active_lyrics(song_id)
    await sync_hub.broadcast_lyrics_updated(song_id, doc.model_dump())
    return doc


async def fetch_active_lyrics_optional(song_id: str) -> LyricsDocumentOut | None:
    async with get_db_connection() as db:
        vcur = await db.execute(
            """
            SELECT * FROM lyrics_versions
            WHERE song_id = ? AND is_active = 1
            ORDER BY created_at DESC LIMIT 1
            """,
            (song_id,),
        )
        version = await vcur.fetchone()
        if not version:
            return None

        lcur = await db.execute(
            "SELECT * FROM lyric_lines WHERE lyrics_version_id = ? ORDER BY line_index ASC",
            (version["id"],),
        )
        line_rows = await lcur.fetchall()

        lines_out: list[LyricLineOut] = []
        for lr in line_rows:
            wcur = await db.execute(
                "SELECT * FROM lyric_words WHERE line_id = ? ORDER BY word_index ASC",
                (lr["id"],),
            )
            word_rows = await wcur.fetchall()
            lines_out.append(
                LyricLineOut(
                    id=lr["id"],
                    line_index=lr["line_index"],
                    text=lr["text"],
                    start_ms=lr["start_ms"],
                    end_ms=lr["end_ms"],
                    words=[
                        LyricWordOut(
                            id=wr["id"],
                            word_index=wr["word_index"],
                            word=wr["word"],
                            start_ms=wr["start_ms"],
                            end_ms=wr["end_ms"],
                            confidence=wr["confidence"],
                        )
                        for wr in word_rows
                    ],
                )
            )

        return LyricsDocumentOut(
            id=version["id"],
            song_id=version["song_id"],
            source=version["source"],
            language=version["language"],
            is_active=bool(version["is_active"]),
            created_at=version["created_at"],
            lines=lines_out,
        )


async def fetch_active_lyrics(song_id: str) -> LyricsDocumentOut:
    doc = await fetch_active_lyrics_optional(song_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="No lyrics found for this song")
    return doc


@router.get("/{song_id}/lyrics", response_model=LyricsDocumentOut)
async def get_lyrics(song_id: str) -> LyricsDocumentOut:
    async with get_db_connection() as db:
        scur = await db.execute("SELECT 1 FROM songs WHERE id = ?", (song_id,))
        if not await scur.fetchone():
            raise HTTPException(status_code=404, detail="Song not found")
    return await fetch_active_lyrics(song_id)


@router.put("/{song_id}/lyrics", response_model=LyricsDocumentOut)
async def put_lyrics(song_id: str, payload: LyricsSaveRequest) -> LyricsDocumentOut:
    async with get_db_connection() as db:
        scur = await db.execute("SELECT 1 FROM songs WHERE id = ?", (song_id,))
        if not await scur.fetchone():
            raise HTTPException(status_code=404, detail="Song not found")
    return await save_lyrics_version(
        song_id=song_id,
        lines=payload.lines,
        source=payload.source or "manual_edit",
        language=payload.language,
    )


@router.post("/{song_id}/lyrics/import", response_model=LyricsDocumentOut)
async def import_lyrics(song_id: str, payload: LyricsImportRequest) -> LyricsDocumentOut:
    async with get_db_connection() as db:
        scur = await db.execute("SELECT 1 FROM songs WHERE id = ?", (song_id,))
        if not await scur.fetchone():
            raise HTTPException(status_code=404, detail="Song not found")

    try:
        source, lines = parse_lyrics_content(payload.content, payload.format)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not lines:
        raise HTTPException(
            status_code=400,
            detail="No timestamped lyric lines found. Use LRC ([mm:ss.xx]Text), Enhanced LRC, or JSON format.",
        )

    return await save_lyrics_version(
        song_id=song_id,
        lines=lines,
        source=source,
        language=payload.language,
    )
