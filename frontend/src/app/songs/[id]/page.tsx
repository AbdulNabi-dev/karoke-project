"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Loader2,
  Pause,
  Play,
  QrCode,
  Radio,
  Square,
  Wifi,
} from "lucide-react";
import { PlayerControlsPanel } from "@/components/audio/PlayerControlsPanel";
import { WaveformScrubber } from "@/components/audio/WaveformScrubber";
import { KaraokeLyricsView } from "@/components/lyrics/KaraokeLyricsView";
import { LyricsEditor } from "@/components/lyrics/LyricsEditor";
import { api, getWsBaseUrl, resolveApiUrl } from "@/lib/api";
import { InstrumentalAudioEngine } from "@/lib/audio-engine";
import { cacheSongOffline, getOfflineSong } from "@/lib/offline-cache";
import { SyncWebSocketClient } from "@/lib/sync-client";
import type { LyricLine, LyricsDocument, PairingSession, Song } from "@/lib/types";

export default function SongStudioPage() {
  const params = useParams<{ id: string }>();
  const songId = params?.id;

  const engineRef = useRef<InstrumentalAudioEngine | null>(null);
  const syncWsRef = useRef<SyncWebSocketClient | null>(null);
  const eventsWsRef = useRef<SyncWebSocketClient | null>(null);

  const [song, setSong] = useState<Song | null>(null);
  const [lyrics, setLyrics] = useState<LyricsDocument | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [audioReady, setAudioReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [session, setSession] = useState<PairingSession | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [mobileCount, setMobileCount] = useState(0);
  const [cachedOffline, setCachedOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const broadcastState = useCallback(
    (patch: { playing?: boolean; pos_ms?: number; rate?: number; volume?: number; event?: string }) => {
      syncWsRef.current?.send({
        type: "CONTROL_UPDATE",
        song_id: songId,
        ...patch,
      });
    },
    [songId],
  );

  const loadSongData = useCallback(async () => {
    if (!songId) return;
    setLoading(true);
    setError(null);
    try {
      const s = await api.getSong(songId);
      setSong(s);
      setDurationMs(s.duration_ms);

      const [wf, lyr, off] = await Promise.allSettled([
        api.getWaveform(songId),
        api.getLyrics(songId),
        getOfflineSong(songId),
      ]);
      if (wf.status === "fulfilled") setPeaks(wf.value.peaks);
      if (lyr.status === "fulfilled") setLyrics(lyr.value);
      else setLyrics(null);
      if (off.status === "fulfilled" && off.value) setCachedOffline(true);
    } catch (err: unknown) {
      const off = await getOfflineSong(songId).catch(() => undefined);
      if (off) {
        setSong(off.song);
        setDurationMs(off.song.duration_ms);
        if (off.lyrics) setLyrics(off.lyrics);
        setCachedOffline(true);
        setNotice("Loaded instrumental and lyrics from offline cache.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load track");
      }
    } finally {
      setLoading(false);
    }
  }, [songId]);

  useEffect(() => {
    engineRef.current = new InstrumentalAudioEngine();
    engineRef.current.onEnded(() => {
      setPlaying(false);
      setCurrentTimeMs(0);
      broadcastState({ playing: false, pos_ms: 0 });
    });
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
      syncWsRef.current?.close();
      eventsWsRef.current?.close();
    };
  }, [broadcastState]);

  useEffect(() => {
    void loadSongData();
  }, [loadSongData]);

  useEffect(() => {
    if (!songId) return;
    const client = new SyncWebSocketClient({
      wsUrl: `${getWsBaseUrl()}/ws/events`,
      onMessage: (msg) => {
        if (msg.type === "LYRICS_UPDATED" && msg.song_id === songId) {
          if (msg.lyrics && typeof msg.lyrics === "object") {
            setLyrics(msg.lyrics as LyricsDocument);
          } else {
            void api.getLyrics(songId).then(setLyrics).catch(() => undefined);
          }
        }
      },
    });
    client.connect();
    eventsWsRef.current = client;
    return () => client.close();
  }, [songId]);

  // Smooth playhead loop driven strictly by the instrumental Web Audio clock
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (engineRef.current && playing) {
        setCurrentTimeMs(engineRef.current.getCurrentTimeMs());
      }
      rafId = requestAnimationFrame(tick);
    };
    if (playing) rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const ensureAudioLoaded = async (): Promise<boolean> => {
    if (audioReady && engineRef.current) return true;
    if (!song || !engineRef.current) return false;
    setError(null);
    try {
      const off = await getOfflineSong(song.id).catch(() => undefined);
      let audioBuf: ArrayBuffer;
      if (off?.audio) {
        audioBuf = off.audio;
      } else {
        const res = await fetch(resolveApiUrl(song.audio_url || song.original_url));
        if (!res.ok) throw new Error(`Audio HTTP ${res.status}`);
        audioBuf = await res.arrayBuffer();
      }
      const res = await engineRef.current.loadAudioBuffer(audioBuf);
      engineRef.current.setVolume(volume, muted);
      engineRef.current.setPlaybackRate(playbackRate);
      setDurationMs(res.durationMs);
      setAudioReady(true);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to decode instrumental audio");
      return false;
    }
  };

  const handlePlayPause = async () => {
    const ok = await ensureAudioLoaded();
    if (!ok || !engineRef.current) return;
    if (playing) {
      const pos = engineRef.current.pause();
      setPlaying(false);
      setCurrentTimeMs(pos);
      broadcastState({ playing: false, pos_ms: pos, rate: playbackRate });
    } else {
      await engineRef.current.play();
      const pos = engineRef.current.getCurrentTimeMs();
      setPlaying(true);
      broadcastState({ playing: true, pos_ms: pos, rate: playbackRate });
    }
  };

  const handleStop = () => {
    if (!engineRef.current) return;
    engineRef.current.stop();
    setPlaying(false);
    setCurrentTimeMs(0);
    broadcastState({ playing: false, pos_ms: 0, rate: playbackRate, event: "seek" });
  };

  const handleSeek = (ms: number) => {
    setCurrentTimeMs(ms);
    if (engineRef.current && audioReady) {
      const clamped = engineRef.current.seek(ms);
      broadcastState({ playing, pos_ms: clamped, rate: playbackRate, event: "seek" });
    } else {
      broadcastState({ playing: false, pos_ms: ms, rate: playbackRate, event: "seek" });
    }
  };

  const handleVolumeChange = (nextVol: number, nextMuted: boolean) => {
    setVolume(nextVol);
    setMuted(nextMuted);
    engineRef.current?.setVolume(nextVol, nextMuted);
    broadcastState({ volume: nextMuted ? 0 : nextVol });
  };

  const handleRateChange = (nextRate: number) => {
    const clamped = engineRef.current
      ? engineRef.current.setPlaybackRate(nextRate)
      : Math.max(0.5, Math.min(2.0, nextRate));
    const pos = engineRef.current ? engineRef.current.getCurrentTimeMs() : currentTimeMs;
    setPlaybackRate(clamped);
    setCurrentTimeMs(pos);
    broadcastState({ playing, pos_ms: pos, rate: clamped });
  };

  const handleSaveLyrics = async (lang: string, lines: LyricLine[]) => {
    if (!songId) return;
    const saved = await api.saveLyrics(songId, { language: lang, source: "manual_edit", lines });
    setLyrics(saved);
    setNotice("Lyrics saved and pushed to connected mobile displays.");
  };

  const handleImportLyrics = async (content: string, format: "auto" | "lrc" | "json", lang: string) => {
    if (!songId) return;
    const saved = await api.importLyrics(songId, { content, format, language: lang });
    setLyrics(saved);
    setNotice(`Imported ${saved.lines.length} lyric lines and synced to mobile displays.`);
  };

  const connectHostSocket = useCallback(
    (sess: PairingSession) => {
      syncWsRef.current?.close();
      const ws = new SyncWebSocketClient({
        wsUrl: `${getWsBaseUrl()}/ws/session/${sess.id}?token=${encodeURIComponent(sess.token)}&role=host`,
        onOpen: () => {
          ws.send({
            type: "CONTROL_UPDATE",
            song_id: songId,
            playing: engineRef.current?.isPlaying() ?? false,
            pos_ms: engineRef.current?.getCurrentTimeMs() ?? 0,
            rate: engineRef.current?.getPlaybackRate() ?? 1,
            volume: muted ? 0 : volume,
          });
        },
        onMessage: (msg) => {
          if (msg.type === "DEVICE_LIST" && typeof msg.mobiles === "number") {
            setMobileCount(msg.mobiles);
          } else if (msg.type === "SESSION_SNAPSHOT" && msg.devices && typeof msg.devices === "object") {
            const dev = msg.devices as { mobiles?: number };
            if (typeof dev.mobiles === "number") setMobileCount(dev.mobiles);
          }
        },
      });
      ws.connect();
      syncWsRef.current = ws;
    },
    [songId, muted, volume],
  );

  const handleCreateSession = async (forceNew = false) => {
    if (!songId) return;
    if (!forceNew && session) {
      setShowQr(true);
      return;
    }
    setError(null);
    try {
      const sess = await api.createSession(songId);
      setSession(sess);
      setShowQr(true);
      connectHostSocket(sess);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to start QR pairing session");
    }
  };

  const handleCacheOffline = async () => {
    if (!song) return;
    setNotice("Caching instrumental & lyrics for offline playback...");
    try {
      const audio = await fetch(resolveApiUrl(song.audio_url || song.original_url)).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      });
      await cacheSongOffline({ song, audio, lyrics: lyrics ?? undefined });
      setCachedOffline(true);
      setNotice("Saved instrumental & lyrics to browser offline cache (IndexedDB).");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to cache song offline");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-zinc-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading studio...
      </div>
    );
  }

  if (!song) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-10">
        <p className="text-rose-300">{error ?? "Track not found."}</p>
        <Link href="/library" className="mt-4 inline-flex items-center gap-1 text-sm text-stage-accent">
          <ArrowLeft className="h-4 w-4" /> Back to library
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/library" className="mb-1 inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Library
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{song.title}</h1>
          <p className="text-xs text-zinc-400">
            {song.artist || "Unknown artist"} • Instrumental Playback
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCacheOffline()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stage-border bg-stage-card px-3 py-2 text-xs text-zinc-200 hover:border-zinc-500"
          >
            <Download className="h-3.5 w-3.5" />
            {cachedOffline ? "Cached Offline" : "Save Offline"}
          </button>
          <button
            type="button"
            onClick={() => void handleCreateSession()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stage-accent px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
          >
            <QrCode className="h-3.5 w-3.5" />
            Pair Mobile {mobileCount > 0 ? `(${mobileCount})` : ""}
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {showQr && session && (
        <div className="flex flex-wrap items-center gap-5 rounded-2xl border border-stage-accent/40 bg-stage-card p-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolveApiUrl(session.qr_url)}
            alt="Mobile pairing QR code"
            className="h-36 w-36 rounded-xl bg-white p-2"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <Radio className="h-4 w-4 text-stage-accent" />
              Scan on your phone (same Wi-Fi network)
            </div>
            <p className="break-all rounded-lg bg-stage-surface px-3 py-2 font-mono text-xs text-zinc-300">
              {session.join_url}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                {mobileCount} mobile device{mobileCount === 1 ? "" : "s"} connected
              </span>
              <a
                href={session.join_url}
                target="_blank"
                rel="noreferrer"
                className="text-stage-accent hover:underline"
              >
                Open Mobile Preview ↗
              </a>
              <button
                type="button"
                onClick={() => void handleCreateSession(true)}
                className="text-zinc-400 hover:text-white"
              >
                Regenerate QR
              </button>
              <button type="button" onClick={() => setShowQr(false)} className="text-zinc-500 hover:text-zinc-200">
                Hide
              </button>
            </div>
            {(session.join_url.includes("localhost") || session.join_url.includes("127.0.0.1")) && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Warning: QR URL uses localhost, which phones cannot reach. Ensure Wi-Fi is connected and restart the
                backend, or set <code>SYNCKARAOKE_LAN_IP_OVERRIDE</code> in <code>backend/.env</code>.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <KaraokeLyricsView
            lines={lyrics?.lines ?? []}
            currentTimeMs={currentTimeMs}
            fontSizePx={30}
            onSeekMs={handleSeek}
          />

          <div className="space-y-4 rounded-2xl border border-stage-border bg-stage-card p-5">
            <WaveformScrubber
              peaks={peaks}
              durationMs={durationMs}
              currentTimeMs={currentTimeMs}
              onSeekMs={handleSeek}
            />
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void handlePlayPause()}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-stage-accent px-6 text-sm font-semibold text-zinc-950 hover:bg-cyan-300"
              >
                {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                {playing ? "Pause" : "Play Instrumental"}
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-stage-border bg-stage-surface text-zinc-300 hover:text-white"
                aria-label="Stop playback"
              >
                <Square className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div>
          <PlayerControlsPanel
            volume={volume}
            muted={muted}
            playbackRate={playbackRate}
            onVolumeChange={handleVolumeChange}
            onRateChange={handleRateChange}
            onSelectSink={async (id) => {
              await engineRef.current?.setOutputSink(id);
            }}
          />
        </div>
      </div>

      <LyricsEditor
        key={lyrics?.id ?? "empty"}
        initialLines={lyrics?.lines ?? []}
        language={lyrics?.language ?? "en"}
        currentTimeMs={currentTimeMs}
        onSave={handleSaveLyrics}
        onImport={handleImportLyrics}
        onSeekMs={handleSeek}
      />
    </div>
  );
}
