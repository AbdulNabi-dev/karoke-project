"use client";

import { useEffect, useState } from "react";
import { Gauge, Speaker, Volume2, VolumeX } from "lucide-react";
import {
  type AudioOutputDevice,
  detectSinkSupport,
  listAudioOutputDevices,
} from "@/lib/audio-engine";

interface PlayerControlsPanelProps {
  volume: number;
  muted: boolean;
  playbackRate: number;
  onVolumeChange: (volume: number, muted: boolean) => void;
  onRateChange: (rate: number) => void;
  onSelectSink: (deviceId: string) => Promise<void>;
}

const SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5];

export function PlayerControlsPanel({
  volume,
  muted,
  playbackRate,
  onVolumeChange,
  onRateChange,
  onSelectSink,
}: PlayerControlsPanelProps) {
  const [devices, setDevices] = useState<AudioOutputDevice[]>([]);
  const [supportsSinkId, setSupportsSinkId] = useState(false);
  const [primarySink, setPrimarySink] = useState("default");

  useEffect(() => {
    const info = detectSinkSupport();
    setSupportsSinkId(info.audioContextSetSinkId);
    if (info.mediaDevicesAvailable) {
      void listAudioOutputDevices().then(setDevices);
    }
  }, []);

  return (
    <div className="space-y-5 rounded-2xl border border-stage-border bg-stage-card p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-zinc-200">Instrumental Player</h3>
        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
          Master Clock
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-200">Instrumental Volume</span>
          <div className="flex items-center gap-2">
            <span className="tabular-nums text-zinc-400">{muted ? "Muted" : `${Math.round(volume * 100)}%`}</span>
            <button
              type="button"
              onClick={() => onVolumeChange(volume, !muted)}
              className="rounded p-1 text-zinc-400 hover:bg-stage-surface hover:text-white"
              aria-label={muted ? "Unmute instrumental" : "Mute instrumental"}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={1.25}
          step={0.01}
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value), false)}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-700 accent-cyan-400"
        />
      </div>

      <div className="space-y-2 border-t border-stage-border pt-4">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
            <Gauge className="h-3.5 w-3.5 text-stage-accent" />
            Playback Speed
          </span>
          <span className="tabular-nums text-zinc-300">{playbackRate.toFixed(2)}×</span>
        </div>
        <input
          type="range"
          min={0.5}
          max={2.0}
          step={0.05}
          value={playbackRate}
          onChange={(e) => onRateChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-700 accent-emerald-400"
        />
        <div className="flex gap-1.5">
          {SPEED_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onRateChange(preset)}
              className={`flex-1 rounded-md border py-1 text-[11px] font-medium transition ${
                Math.abs(playbackRate - preset) < 0.01
                  ? "border-stage-accent bg-cyan-500/15 text-stage-accent"
                  : "border-stage-border bg-stage-surface text-zinc-400 hover:text-white"
              }`}
            >
              {preset}×
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-stage-border pt-4">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-300">
          <Speaker className="h-3.5 w-3.5 text-stage-accent" />
          Audio Output Device
        </div>

        {!supportsSinkId ? (
          <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            Use macOS Sound settings to switch output in Safari, or open in Chrome for in-app device selection.
          </p>
        ) : (
          <select
            value={primarySink}
            onChange={(e) => {
              const id = e.target.value;
              setPrimarySink(id);
              void onSelectSink(id);
            }}
            className="w-full rounded-lg border border-stage-border bg-stage-surface px-2.5 py-1.5 text-xs text-zinc-100"
          >
            <option value="default">System Default Output</option>
            {devices
              .filter((d) => d.deviceId !== "default")
              .map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
          </select>
        )}
      </div>

      <div className="rounded-xl border border-stage-border bg-stage-surface p-3 text-[11px] text-zinc-400">
        <p className="font-medium text-zinc-200">Playing alongside Apple Music</p>
        <p className="mt-1">
          Apple Music remains a separate macOS app. Lower Apple Music volume manually when singing with your uploaded
          instrumental track here.
        </p>
      </div>
    </div>
  );
}
