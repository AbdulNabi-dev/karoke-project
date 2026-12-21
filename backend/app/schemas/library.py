from __future__ import annotations

from pydantic import BaseModel, Field


class SongOut(BaseModel):
    id: str
    sha256: str
    title: str
    artist: str
    album: str
    duration_ms: float
    sample_rate: int
    channels: int
    mime_type: str
    original_filename: str
    file_size_bytes: int
    status: str
    error_message: str | None = None
    audio_url: str
    original_url: str
    waveform_url: str
    has_lyrics: bool = False
    created_at: str
    updated_at: str


class SongUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    artist: str | None = Field(default=None, max_length=255)
    album: str | None = Field(default=None, max_length=255)


class UploadItemResult(BaseModel):
    filename: str
    duplicate: bool
    song: SongOut


class BatchUploadResponse(BaseModel):
    uploaded: list[UploadItemResult]
    errors: list[dict[str, str]] = Field(default_factory=list)


class PlaylistCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)


class PlaylistUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class PlaylistItemsUpdate(BaseModel):
    song_ids: list[str]


class PlaylistOut(BaseModel):
    id: str
    name: str
    description: str
    song_count: int = 0
    songs: list[SongOut] = Field(default_factory=list)
    created_at: str
    updated_at: str
