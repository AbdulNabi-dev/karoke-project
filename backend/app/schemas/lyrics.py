from __future__ import annotations

from pydantic import BaseModel, Field


class LyricWordIn(BaseModel):
    word_index: int = Field(ge=0)
    word: str = Field(min_length=1, max_length=120)
    start_ms: float = Field(ge=0)
    end_ms: float = Field(ge=0)
    confidence: float | None = None


class LyricLineIn(BaseModel):
    line_index: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=500)
    start_ms: float = Field(ge=0)
    end_ms: float = Field(ge=0)
    words: list[LyricWordIn] = Field(default_factory=list)


class LyricsSaveRequest(BaseModel):
    language: str = Field(default="en", max_length=16)
    source: str = Field(default="manual_edit", max_length=32)
    lines: list[LyricLineIn] = Field(default_factory=list)


class LyricsImportRequest(BaseModel):
    content: str = Field(min_length=1, max_length=500_000)
    format: str = Field(default="auto", pattern="^(auto|lrc|json)$")
    language: str = Field(default="en", max_length=16)


class LyricWordOut(LyricWordIn):
    id: str


class LyricLineOut(BaseModel):
    id: str
    line_index: int
    text: str
    start_ms: float
    end_ms: float
    words: list[LyricWordOut] = Field(default_factory=list)


class LyricsDocumentOut(BaseModel):
    id: str
    song_id: str
    source: str
    language: str
    is_active: bool
    created_at: str
    lines: list[LyricLineOut] = Field(default_factory=list)


class SessionCreateRequest(BaseModel):
    active_song_id: str | None = None
    ttl_hours: int = Field(default=12, ge=1, le=72)


class SessionOut(BaseModel):
    id: str
    token: str
    join_url: str
    qr_url: str
    lan_ip: str | None = None
    active_song_id: str | None = None
    is_active: bool
    created_at: str
    expires_at: str
