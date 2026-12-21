"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, FileAudio, Loader2, Music2, Play, Trash2, UploadCloud } from "lucide-react";
import { api } from "@/lib/api";
import { formatBytes, formatDuration } from "@/lib/format";
import type { Song } from "@/lib/types";

export default function LibraryPage() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSongs = useCallback(async () => {
    try {
      setError(null);
      const data = await api.listSongs();
      setSongs(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load library");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSongs();
  }, [loadSongs]);

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadSongs(files);
      const added = res.uploaded.filter((u) => !u.duplicate).length;
      const dups = res.uploaded.filter((u) => u.duplicate).length;
      const parts = [`Uploaded ${added} instrumental${added === 1 ? "" : "s"}`];
      if (dups) parts.push(`${dups} duplicate${dups === 1 ? "" : "s"} reused`);
      if (res.errors.length) parts.push(`${res.errors.length} failed`);
      setNotice(parts.join(" • "));
      if (res.errors.length) {
        setError(res.errors.map((e) => `${e.filename}: ${e.error}`).join("; "));
      }
      await loadSongs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (song: Song) => {
    if (!window.confirm(`Delete "${song.title}" and its stored lyrics?`)) return;
    try {
      await api.deleteSong(song.id);
      setSongs((prev) => prev.filter((s) => s.id !== song.id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete track");
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Instrumental Library</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Upload your own prepared instrumental audio files (MP3, WAV, FLAC, M4A, OGG). No Apple Music extraction.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 rounded-lg bg-stage-accent px-4 py-2 text-sm font-medium text-zinc-950 transition hover:bg-cyan-300 disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
          Upload Instrumentals
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.webm,audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`mb-6 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition ${
          dragActive
            ? "border-stage-accent bg-cyan-500/10"
            : "border-stage-border bg-stage-surface hover:border-zinc-500"
        }`}
      >
        <UploadCloud className={`h-9 w-9 ${dragActive ? "text-stage-accent" : "text-zinc-500"}`} />
        <p className="mt-3 text-sm font-medium text-zinc-200">
          {uploading ? "Uploading instrumental files..." : "Drag & drop one or more instrumental tracks, or click to browse"}
        </p>
        <p className="mt-1 text-xs text-zinc-500">Stored locally on your MacBook for instant offline playback</p>
      </div>

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-zinc-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading library...
        </div>
      ) : songs.length === 0 ? (
        <div className="rounded-2xl border border-stage-border bg-stage-card p-12 text-center">
          <Music2 className="mx-auto h-10 w-10 text-zinc-600" />
          <p className="mt-3 text-sm text-zinc-300">No instrumental tracks uploaded yet.</p>
          <p className="mt-1 text-xs text-zinc-500">Upload a file above, then add or import timestamped lyrics.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-stage-border bg-stage-card">
          <div className="divide-y divide-stage-border">
            {songs.map((song) => (
              <div
                key={song.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-zinc-800/30"
              >
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/10 text-stage-accent">
                    <FileAudio className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <Link
                      href={`/songs/${song.id}`}
                      className="block truncate text-sm font-medium text-white hover:text-stage-accent"
                    >
                      {song.title}
                    </Link>
                    <p className="truncate text-xs text-zinc-400">
                      {song.artist || "Unknown artist"} • {formatDuration(song.duration_ms)} •{" "}
                      {formatBytes(song.file_size_bytes)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs text-emerald-300">
                    Ready
                  </span>
                  {song.has_lyrics && (
                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-xs text-cyan-300">
                      Lyrics
                    </span>
                  )}
                  <Link
                    href={`/songs/${song.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stage-border bg-stage-surface px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-stage-accent hover:text-white"
                  >
                    <Play className="h-3.5 w-3.5 text-stage-accent" />
                    Play
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleDelete(song)}
                    aria-label={`Delete ${song.title}`}
                    className="rounded-lg border border-stage-border p-1.5 text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
