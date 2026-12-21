"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ListMusic, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import type { Playlist, Song } from "@/lib/types";

export default function PlaylistsPage() {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const [pls, allSongs] = await Promise.all([api.listPlaylists(), api.listSongs()]);
      setPlaylists(pls);
      setSongs(allSongs);
      setSelectedId((prev) => (prev && pls.some((p) => p.id === prev) ? prev : pls[0]?.id ?? null));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load playlists");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = playlists.find((p) => p.id === selectedId) ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const created = await api.createPlaylist(name.trim(), description.trim());
      setName("");
      setDescription("");
      setPlaylists((prev) => [created, ...prev]);
      setSelectedId(created.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create playlist");
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this playlist?")) return;
    await api.deletePlaylist(id);
    await refresh();
  };

  const updateOrder = async (playlist: Playlist, nextIds: string[]) => {
    try {
      const updated = await api.setPlaylistItems(playlist.id, nextIds);
      setPlaylists((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update playlist items");
    }
  };

  const moveItem = (idx: number, delta: number) => {
    if (!selected) return;
    const ids = selected.songs.map((s) => s.id);
    const target = idx + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    void updateOrder(selected, ids);
  };

  const removeItem = (idx: number) => {
    if (!selected) return;
    const ids = selected.songs.map((s) => s.id);
    ids.splice(idx, 1);
    void updateOrder(selected, ids);
  };

  const addSong = (songId: string) => {
    if (!selected) return;
    const ids = selected.songs.map((s) => s.id);
    if (ids.includes(songId)) return;
    void updateOrder(selected, [...ids, songId]);
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Playlists</h1>
        <p className="mt-1 text-sm text-zinc-400">Organize karaoke sets and queue order for live sessions.</p>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <form onSubmit={(e) => void handleCreate(e)} className="rounded-2xl border border-stage-border bg-stage-card p-4">
            <h2 className="text-sm font-medium text-zinc-200">New Playlist</h2>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Friday Karaoke Night"
              className="mt-3 w-full rounded-lg border border-stage-border bg-stage-surface px-3 py-2 text-sm text-white outline-none focus:border-stage-accent"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              className="mt-2 w-full rounded-lg border border-stage-border bg-stage-surface px-3 py-2 text-sm text-white outline-none focus:border-stage-accent"
            />
            <button
              type="submit"
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stage-accent px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-cyan-300"
            >
              <Plus className="h-4 w-4" /> Create Playlist
            </button>
          </form>

          <div className="space-y-2">
            {playlists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => setSelectedId(pl.id)}
                className={`flex cursor-pointer items-center justify-between rounded-xl border p-3.5 transition ${
                  pl.id === selectedId
                    ? "border-stage-accent bg-cyan-500/10"
                    : "border-stage-border bg-stage-card hover:border-zinc-600"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{pl.name}</p>
                  <p className="text-xs text-zinc-400">
                    {pl.song_count} track{pl.song_count === 1 ? "" : "s"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDelete(pl.id);
                  }}
                  className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-300"
                  aria-label={`Delete ${pl.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6 lg:col-span-2">
          {!selected ? (
            <div className="rounded-2xl border border-stage-border bg-stage-card p-12 text-center text-zinc-400">
              <ListMusic className="mx-auto h-10 w-10 text-zinc-600" />
              <p className="mt-3 text-sm">Create or select a playlist to manage its tracks.</p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-stage-border bg-stage-card p-5">
                <h2 className="text-xl font-semibold">{selected.name}</h2>
                {selected.description && <p className="mt-1 text-sm text-zinc-400">{selected.description}</p>}

                <div className="mt-5 divide-y divide-stage-border">
                  {selected.songs.length === 0 ? (
                    <p className="py-6 text-center text-sm text-zinc-500">No songs in this playlist yet.</p>
                  ) : (
                    selected.songs.map((song, idx) => (
                      <div key={song.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <Link href={`/songs/${song.id}`} className="truncate text-sm font-medium hover:text-stage-accent">
                            {idx + 1}. {song.title}
                          </Link>
                          <p className="text-xs text-zinc-400">{formatDuration(song.duration_ms)}</p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveItem(idx, -1)}
                            disabled={idx === 0}
                            className="rounded p-1.5 text-zinc-400 hover:bg-stage-surface hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveItem(idx, 1)}
                            disabled={idx === selected.songs.length - 1}
                            className="rounded p-1.5 text-zinc-400 hover:bg-stage-surface hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            className="rounded p-1.5 text-zinc-400 hover:bg-stage-surface hover:text-rose-300"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-stage-border bg-stage-card p-5">
                <h3 className="text-sm font-medium text-zinc-200">Add Songs from Library</h3>
                <div className="mt-3 space-y-2">
                  {songs.filter((s) => !selected.songs.some((ps) => ps.id === s.id)).length === 0 ? (
                    <p className="text-xs text-zinc-500">All uploaded songs are already in this playlist.</p>
                  ) : (
                    songs
                      .filter((s) => !selected.songs.some((ps) => ps.id === s.id))
                      .map((song) => (
                        <div
                          key={song.id}
                          className="flex items-center justify-between rounded-lg border border-stage-border bg-stage-surface px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm text-zinc-200">{song.title}</p>
                            <p className="text-xs text-zinc-500">{formatDuration(song.duration_ms)}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => addSong(song.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-stage-border px-2.5 py-1 text-xs text-stage-accent hover:border-stage-accent"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add
                          </button>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
