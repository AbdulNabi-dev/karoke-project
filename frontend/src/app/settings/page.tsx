"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CloudOff, HardDrive, Music4, QrCode, RefreshCw, Trash2, XCircle } from "lucide-react";
import { api, resolveApiUrl } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { listOfflineSongs, removeOfflineSong } from "@/lib/offline-cache";
import type { PairingSession, SystemCapabilities } from "@/lib/types";

interface OfflineEntrySummary {
  id: string;
  title: string;
  artist: string;
  bytes: number;
  hasLyrics: boolean;
  cachedAt: number;
}

export default function SettingsPage() {
  const [caps, setCaps] = useState<SystemCapabilities | null>(null);
  const [sessions, setSessions] = useState<PairingSession[]>([]);
  const [offlineItems, setOfflineItems] = useState<OfflineEntrySummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [c, s] = await Promise.all([api.capabilities(), api.listSessions()]);
      setCaps(c);
      setSessions(s);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load backend settings");
    }
    try {
      const cached = await listOfflineSongs();
      setOfflineItems(
        cached.map((entry) => ({
          id: entry.song.id,
          title: entry.song.title,
          artist: entry.song.artist,
          bytes: entry.audio?.byteLength ?? 0,
          hasLyrics: Boolean(entry.lyrics?.lines.length),
          cachedAt: entry.cachedAt,
        })),
      );
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const createQrSession = async () => {
    try {
      const sess = await api.createSession();
      setSessions((prev) => [sess, ...prev]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create session");
    }
  };

  const revokeSession = async (id: string) => {
    await api.revokeSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const deleteOffline = async (id: string) => {
    await removeOfflineSong(id);
    setOfflineItems((prev) => prev.filter((item) => item.id !== id));
  };

  const BoolRow = ({ label, ok, detail }: { label: string; ok: boolean; detail?: string }) => (
    <div className="flex items-center justify-between py-2 text-sm">
      <div>
        <span className="text-zinc-200">{label}</span>
        {detail && <p className="text-xs text-zinc-500">{detail}</p>}
      </div>
      {ok ? (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> Ready
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-xs text-amber-300">
          <XCircle className="h-4 w-4" /> Missing
        </span>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Settings & System</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Offline storage, local Wi-Fi QR sessions, and Apple Music companion workflow details.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stage-border bg-stage-card px-3 py-2 text-xs text-zinc-200 hover:border-zinc-500"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-stage-border bg-stage-card p-5">
          <h2 className="mb-3 text-sm font-medium text-zinc-200">Local Runtime Status</h2>
          {caps ? (
            <div className="divide-y divide-stage-border">
              <BoolRow
                label="ffmpeg (audio probing & waveforms)"
                ok={caps.ffmpeg_available}
                detail={caps.ffmpeg_path ?? undefined}
              />
              <BoolRow label="Offline-first local storage" ok={caps.offline_ready} detail={`${caps.disk_free_gb} GB free`} />
              <div className="py-2 text-xs text-zinc-400">
                Mode: <span className="font-mono text-zinc-200">{caps.mode}</span> • Python {caps.python_version}
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Connecting to backend...</p>
          )}

          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3 text-xs text-cyan-100">
            <Music4 className="mt-0.5 h-4 w-4 shrink-0 text-stage-accent" />
            <p>
              {caps?.apple_music_note ??
                "Apple Music remains a separate macOS application. Upload your own prepared instrumental files and user-supplied or licensed timestamped lyrics."}
            </p>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-stage-border bg-stage-card p-5">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-xs text-emerald-100">
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Zero Cloud / Zero Mandatory AI Dependencies</p>
              <p className="mt-1 text-emerald-200/80">
                Demucs and Whisper are removed. Playback, waveforms, lyrics sync, and mobile QR pairing run completely
                locally on your MacBook Air M5 over local Wi-Fi.
              </p>
            </div>
          </div>

          <div className="border-t border-stage-border pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium text-zinc-200">
                <HardDrive className="h-4 w-4 text-stage-accent" />
                Offline Browser Cache ({offlineItems.length})
              </span>
            </div>
            {offlineItems.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No instrumentals cached yet. Open a track in Studio and click &ldquo;Save Offline&rdquo;.
              </p>
            ) : (
              <div className="space-y-2">
                {offlineItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-lg border border-stage-border bg-stage-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-200">{item.title}</p>
                      <p className="text-zinc-500">
                        {formatBytes(item.bytes)} • {item.hasLyrics ? "Lyrics cached" : "Audio only"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteOffline(item.id)}
                      className="rounded p-1 text-zinc-400 hover:text-rose-300"
                      aria-label={`Remove offline cache for ${item.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-stage-border bg-stage-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-medium text-zinc-200">Active QR Pairing Sessions</h2>
            <p className="text-xs text-zinc-400">
              Detected LAN IP: <span className="font-mono text-zinc-200">{caps?.lan_ip ?? "Not detected"}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void createQrSession()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stage-accent px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
          >
            <QrCode className="h-3.5 w-3.5" /> New QR Session
          </button>
        </div>

        {sessions.length === 0 ? (
          <p className="text-xs text-zinc-500">No active pairing sessions.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="flex items-center gap-4 rounded-xl border border-stage-border bg-stage-surface p-3"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveApiUrl(sess.qr_url)}
                  alt={`QR code for session ${sess.id}`}
                  className="h-24 w-24 shrink-0 rounded-lg bg-white p-1.5"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-xs font-semibold text-white">Session {sess.id}</p>
                  <p className="break-all font-mono text-[10px] text-zinc-400">{sess.join_url}</p>
                  <button
                    type="button"
                    onClick={() => void revokeSession(sess.id)}
                    className="rounded border border-rose-500/30 px-2 py-0.5 text-[11px] text-rose-300 hover:bg-rose-500/10"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
