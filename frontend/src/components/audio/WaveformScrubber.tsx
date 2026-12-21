"use client";

import { formatDuration } from "@/lib/format";

interface WaveformScrubberProps {
  peaks: number[];
  durationMs: number;
  currentTimeMs: number;
  onSeekMs: (ms: number) => void;
}

export function WaveformScrubber({ peaks, durationMs, currentTimeMs, onSeekMs }: WaveformScrubberProps) {
  const ratio = durationMs > 0 ? Math.max(0, Math.min(1, currentTimeMs / durationMs)) : 0;
  const bars = peaks.length ? peaks : Array.from({ length: 80 }, () => 0.18);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (durationMs <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekMs(Math.round(frac * durationMs));
  };

  return (
    <div className="space-y-1.5">
      <div
        onClick={handleClick}
        className="flex h-16 cursor-pointer items-center gap-[2px] rounded-xl border border-stage-border bg-stage-surface px-3"
        role="slider"
        aria-label="Playback position"
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs)}
        aria-valuenow={Math.round(currentTimeMs)}
      >
        {bars.map((peak, idx) => {
          const pos = idx / bars.length;
          const played = pos <= ratio;
          return (
            <div
              key={idx}
              className={`flex-1 rounded-full transition-colors ${played ? "bg-stage-accent" : "bg-zinc-700"}`}
              style={{ height: `${Math.max(12, Math.round(peak * 100))}%` }}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-xs tabular-nums text-zinc-400">
        <span>{formatDuration(currentTimeMs)}</span>
        <span>{formatDuration(durationMs)}</span>
      </div>
    </div>
  );
}
