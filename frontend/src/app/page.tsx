"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Cpu, HardDrive, Library, ListMusic, Play, Radio, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import type { Song, SystemCapabilities, SystemHealth } from "@/lib/types";

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
        ok
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          : "border-amber-500/30 bg-amber-500/10 text-amber-300"
      }`}
    >
      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

export default function HomePage() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [caps, setCaps] = useState<SystemCapabilities | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.health(), api.capabilities(), api.listSongs()])
      .then(([h, c, s]) => {
        setHealth(h);
        setCaps(c);
        setSongs(s);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to reach backend");
      });
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Studio Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Play prepared instrumental tracks locally and sync word-level lyrics to mobile over Wi-Fi.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/library"
            className="inline-flex items-center gap-1.5 rounded-lg bg-stage-accent px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
          >
            <Library className="h-3.5 w-3.5" /> Upload Instrumentals
          </Link>
          <StatusBadge ok={Boolean(health)} label={health ? "Backend Connected" : "Backend Offline"} />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}. Start both servers with <code>./scripts/dev.sh</code>.
        </div>
      )}

      {caps && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-stage-border bg-stage-card p-5">
            <div className="flex items-center gap-2 text-sm text-zinc-400">
              <Cpu className="h-4 w-4 text-stage-accent" />
              System Runtime
            </div>
            <p className="mt-3 text-lg font-medium">{caps.machine}</p>
            <p className="mt-1 text-xs text-zinc-400">Python {caps.python_version} • Instrumental Sync</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusBadge ok={caps.ffmpeg_available} label={caps.ffmpeg_available ? "ffmpeg ready" : "ffmpeg missing"} />
            </div>
          </div>

          <div className="rounded-xl border border-stage-border bg-stage-card p-5">
            <div className="flex items-center gap-2 text-sm text-zinc-400">
              <Radio className="h-4 w-4 text-stage-accent" />
              Local Wi-Fi Sync
            </div>
            <p className="mt-3 text-lg font-medium">{caps.lan_ip ?? "Not detected"}</p>
            <p className="mt-1 text-xs text-zinc-400">Used for mobile QR pairing</p>
          </div>

          <div className="rounded-xl border border-stage-border bg-stage-card p-5">
            <div className="flex items-center gap-2 text-sm text-zinc-400">
              <HardDrive className="h-4 w-4 text-stage-accent" />
              Local Storage
            </div>
            <p className="mt-3 text-lg font-medium">{caps.disk_free_gb} GB free</p>
            <p className="mt-1 truncate text-xs text-zinc-400">{caps.storage_dir}</p>
          </div>

          <div className="rounded-xl border border-stage-border bg-stage-card p-5 sm:col-span-2 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-zinc-200">Companion Playback Mode</h2>
              <Link href="/settings" className="text-xs text-stage-accent hover:underline">
                System Settings →
              </Link>
            </div>
            <p className="mt-2 text-xs text-zinc-400">
              {caps.apple_music_note}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusBadge ok={caps.offline_ready} label="Offline Ready" />
              <StatusBadge ok={true} label="No Cloud Required" />
              <StatusBadge ok={true} label="No Mandatory AI Deps" />
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-stage-border bg-stage-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-200">Recent Instrumentals ({songs.length})</h2>
          <div className="flex items-center gap-3 text-xs">
            <Link href="/playlists" className="inline-flex items-center gap-1 text-zinc-400 hover:text-white">
              <ListMusic className="h-3.5 w-3.5" /> Playlists
            </Link>
            <Link href="/library" className="text-stage-accent hover:underline">
              View All →
            </Link>
          </div>
        </div>

        {songs.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">
            No instrumental tracks uploaded yet. Head to{" "}
            <Link href="/library" className="text-stage-accent hover:underline">
              Library
            </Link>{" "}
            to upload your first file.
          </p>
        ) : (
          <div className="divide-y divide-stage-border">
            {songs.slice(0, 6).map((song) => (
              <div key={song.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <Link href={`/songs/${song.id}`} className="truncate text-sm font-medium text-white hover:text-stage-accent">
                    {song.title}
                  </Link>
                  <p className="text-xs text-zinc-400">
                    {song.artist || "Unknown artist"} • {formatDuration(song.duration_ms)}
                  </p>
                </div>
                <Link
                  href={`/songs/${song.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stage-border bg-stage-surface px-3 py-1.5 text-xs text-zinc-200 hover:border-stage-accent"
                >
                  <Play className="h-3.5 w-3.5 text-stage-accent" /> Open Player
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
