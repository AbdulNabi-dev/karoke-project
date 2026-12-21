"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Maximize2, Minimize2, Minus, Plus, Smartphone, Sun, Wifi, WifiOff } from "lucide-react";
import { KaraokeLyricsView } from "@/components/lyrics/KaraokeLyricsView";
import { api, getWsBaseUrl } from "@/lib/api";
import { extrapolateSongPositionMs, SyncWebSocketClient } from "@/lib/sync-client";
import type { LyricsDocument, PlaybackStateMessage, Song } from "@/lib/types";

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

function MobileLyricsClient() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session") ?? "";
  const token = searchParams.get("token") ?? "";

  const wsRef = useRef<SyncWebSocketClient | null>(null);
  const anchorRef = useRef<PlaybackStateMessage | null>(null);
  const offsetRef = useRef(0);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<"connecting" | "connected" | "disconnected">(
    sessionId && token ? "connecting" : "disconnected",
  );
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [songId, setSongId] = useState<string | null>(null);
  const [song, setSong] = useState<Song | null>(null);
  const [lyrics, setLyrics] = useState<LyricsDocument | null>(null);
  const [displayPosMs, setDisplayPosMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [fontSizePx, setFontSizePx] = useState(34);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockNote, setWakeLockNote] = useState<string | null>(null);

  const loadSongMeta = useCallback(async (id: string, fetchLyricsIfMissing: boolean) => {
    try {
      const s = await api.getSong(id);
      setSong(s);
    } catch {
      // Keep waiting for sync
    }
    if (fetchLyricsIfMissing) {
      try {
        const l = await api.getLyrics(id);
        setLyrics(l);
      } catch {
        setLyrics(null);
      }
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!sessionId || !token) return;
    const wsUrl = `${getWsBaseUrl()}/ws/session/${encodeURIComponent(sessionId)}?token=${encodeURIComponent(token)}&role=mobile`;

    const client = new SyncWebSocketClient({
      wsUrl,
      onStatusChange: setStatus,
      onClockStats: ({ offsetMs, rttMs: rtt }) => {
        offsetRef.current = offsetMs;
        setRttMs(Math.round(rtt));
      },
      onMessage: (msg) => {
        if (msg.type === "SESSION_SNAPSHOT") {
          const pb = msg.playback as PlaybackStateMessage | undefined;
          if (pb) {
            anchorRef.current = pb;
            setPlaying(pb.playing);
            setPlaybackRate(pb.rate || 1);
            setDisplayPosMs(extrapolateSongPositionMs(pb, Date.now(), offsetRef.current));
            if (pb.song_id) {
              setSongId(pb.song_id);
              const hasWsLyrics = Boolean(msg.lyrics && typeof msg.lyrics === "object");
              if (hasWsLyrics) setLyrics(msg.lyrics as LyricsDocument);
              void loadSongMeta(pb.song_id, !hasWsLyrics);
            }
          }
        } else if (msg.type === "PLAYBACK_STATE") {
          const pb = msg as unknown as PlaybackStateMessage;
          anchorRef.current = pb;
          setPlaying(pb.playing);
          setPlaybackRate(pb.rate || 1);
          setDisplayPosMs(extrapolateSongPositionMs(pb, Date.now(), offsetRef.current));
          if (pb.song_id) {
            setSongId((prev) => {
              if (prev !== pb.song_id) void loadSongMeta(pb.song_id!, false);
              return pb.song_id;
            });
          }
        } else if (msg.type === "LYRICS_DATA") {
          if (msg.lyrics && typeof msg.lyrics === "object") {
            setLyrics(msg.lyrics as LyricsDocument);
          } else {
            setLyrics(null);
          }
        } else if (msg.type === "LYRICS_UPDATED") {
          if (msg.lyrics && typeof msg.lyrics === "object") {
            setLyrics(msg.lyrics as LyricsDocument);
          } else if (typeof msg.song_id === "string") {
            void api.getLyrics(msg.song_id).then(setLyrics).catch(() => undefined);
          }
        }
      },
    });

    client.connect();
    wsRef.current = client;
    return () => {
      client.close();
      wsRef.current = null;
    };
  }, [sessionId, token, loadSongMeta]);

  // Local smooth animation strictly synchronized to MacBook instrumental clock anchors
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (anchorRef.current) {
        setDisplayPosMs(extrapolateSongPositionMs(anchorRef.current, Date.now(), offsetRef.current));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen();
      } else {
        // Fallback immersive CSS fullscreen (e.g., iOS Safari)
        setIsFullscreen((v) => !v);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const toggleWakeLock = async () => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) {
      setWakeLockNote("Screen Wake Lock requires HTTPS on mobile browsers or isn't supported here.");
      return;
    }
    try {
      if (wakeLockActive && wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        setWakeLockActive(false);
        setWakeLockNote(null);
      } else {
        wakeLockRef.current = await nav.wakeLock.request("screen");
        setWakeLockActive(true);
        setWakeLockNote(null);
      }
    } catch {
      setWakeLockNote("Could not acquire screen wake lock.");
    }
  };

  if (!sessionId || !token) {
    return (
      <div className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-6 text-center">
        <Smartphone className="h-12 w-12 text-stage-accent" />
        <h1 className="mt-4 text-2xl font-semibold">Mobile Lyrics Display</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Open an instrumental track on your MacBook and click <strong>Pair Mobile</strong> to generate a QR code.
          Scanning it opens this full-screen synchronized lyrics display automatically.
        </p>
        <p className="mt-4 rounded-xl border border-stage-border bg-stage-card px-4 py-2 text-xs text-zinc-400">
          Instrumental audio plays on the MacBook. Word-level lyrics timing streams here over local Wi-Fi.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`flex min-h-screen flex-col bg-stage-bg px-4 py-4 sm:px-8 ${
        isFullscreen ? "fixed inset-0 z-50" : ""
      }`}
    >
      <header
        className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stage-border bg-stage-surface px-4 py-2.5 transition-opacity ${
          isFullscreen ? "opacity-85 hover:opacity-100" : ""
        }`}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">
            {song?.title ?? (songId ? `Track ${songId.slice(0, 6)}` : "Waiting for MacBook...")}
          </p>
          <p className="truncate text-xs text-zinc-400">
            {song?.artist ? `${song.artist} • ` : ""}
            {playing ? "Playing (synced)" : "Paused"}
            {Math.abs(playbackRate - 1) > 0.01 ? ` • ${playbackRate.toFixed(2)}×` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-stage-border bg-stage-card px-1 py-1">
            <button
              type="button"
              onClick={() => setFontSizePx((v) => Math.max(18, v - 4))}
              className="rounded p-1 text-zinc-300 hover:bg-stage-surface"
              aria-label="Decrease font size"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-8 text-center text-[11px] tabular-nums text-zinc-300">{fontSizePx}</span>
            <button
              type="button"
              onClick={() => setFontSizePx((v) => Math.min(72, v + 4))}
              className="rounded p-1 text-zinc-300 hover:bg-stage-surface"
              aria-label="Increase font size"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="rounded-lg border border-stage-border bg-stage-card p-1.5 text-zinc-300 hover:border-stage-accent hover:text-white"
            title={isFullscreen ? "Exit full screen" : "Full-screen lyrics mode"}
            aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => void toggleWakeLock()}
            className={`rounded-lg border p-1.5 text-xs transition ${
              wakeLockActive
                ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                : "border-stage-border bg-stage-card text-zinc-400 hover:text-white"
            }`}
            title="Keep screen awake"
            aria-label="Keep screen awake"
          >
            <Sun className="h-4 w-4" />
          </button>

          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              status === "connected"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
          >
            {status === "connected" ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {status === "connected" ? (rttMs !== null ? `${rttMs}ms` : "Live") : status}
          </span>
        </div>
      </header>

      {wakeLockNote && (
        <p className="mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {wakeLockNote}
        </p>
      )}

      <div className="flex flex-1 flex-col justify-center">
        <KaraokeLyricsView
          lines={lyrics?.lines ?? []}
          currentTimeMs={displayPosMs}
          fontSizePx={isFullscreen ? fontSizePx + 6 : fontSizePx}
          compact
        />
      </div>
    </div>
  );
}

export default function MobilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-stage-bg text-sm text-zinc-400">
          Connecting to MacBook session...
        </div>
      }
    >
      <MobileLyricsClient />
    </Suspense>
  );
}
