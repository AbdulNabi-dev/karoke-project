"use client";

import type { LyricLine } from "@/lib/types";

interface KaraokeLyricsViewProps {
  lines: LyricLine[];
  currentTimeMs: number;
  fontSizePx?: number;
  compact?: boolean;
  onSeekMs?: (ms: number) => void;
}

export function KaraokeLyricsView({
  lines,
  currentTimeMs,
  fontSizePx = 30,
  compact = false,
  onSeekMs,
}: KaraokeLyricsViewProps) {
  if (!lines.length) {
    return (
      <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl border border-stage-border bg-stage-surface p-8 text-center text-zinc-500">
        <p className="text-base font-medium text-zinc-300">No synchronized lyrics yet</p>
        <p className="mt-1 text-xs">
          Generate lyrics with Whisper or add lines manually in the Lyrics Editor.
        </p>
      </div>
    );
  }

  let activeIdx = lines.findIndex((line) => currentTimeMs >= line.start_ms && currentTimeMs <= line.end_ms + 300);
  if (activeIdx === -1) {
    const nextIdx = lines.findIndex((line) => line.start_ms > currentTimeMs);
    activeIdx = nextIdx === -1 ? lines.length - 1 : Math.max(0, nextIdx - 1);
  }

  const startIdx = compact ? Math.max(0, activeIdx - 1) : Math.max(0, activeIdx - 2);
  const endIdx = compact ? Math.min(lines.length, activeIdx + 4) : Math.min(lines.length, activeIdx + 5);
  const visible = lines.slice(startIdx, endIdx);

  return (
    <div className="flex flex-col justify-center gap-5 rounded-2xl border border-stage-border bg-gradient-to-b from-stage-surface to-stage-bg px-6 py-8">
      {visible.map((line, localIdx) => {
        const globalIdx = startIdx + localIdx;
        const isActive = globalIdx === activeIdx;
        const isPast = globalIdx < activeIdx;

        return (
          <div
            key={`${line.line_index}-${line.start_ms}`}
            onClick={() => onSeekMs?.(line.start_ms)}
            className={`transition-all duration-200 ${onSeekMs ? "cursor-pointer" : ""} ${
              isActive
                ? "scale-[1.01] opacity-100"
                : isPast
                  ? "opacity-40 hover:opacity-70"
                  : "opacity-65 hover:opacity-90"
            }`}
            style={{
              fontSize: isActive ? `${fontSizePx}px` : `${Math.round(fontSizePx * 0.72)}px`,
              lineHeight: 1.35,
            }}
          >
            {isActive && line.words.length > 0 ? (
              <p className="flex flex-wrap gap-x-2.5 gap-y-1 font-bold tracking-tight">
                {line.words.map((w) => {
                  const span = Math.max(1, w.end_ms - w.start_ms);
                  const progress = Math.max(0, Math.min(1, (currentTimeMs - w.start_ms) / span));
                  const pct = Math.round(progress * 100);
                  const activeNow = currentTimeMs >= w.start_ms && currentTimeMs <= w.end_ms;
                  return (
                    <span
                      key={`${w.word_index}-${w.start_ms}`}
                      className={`inline-block transition-transform duration-75 ${activeNow ? "scale-105" : ""}`}
                      style={{
                        backgroundImage: `linear-gradient(90deg, #22d3ee ${pct}%, #71717a ${pct}%)`,
                        WebkitBackgroundClip: "text",
                        WebkitTextFillColor: "transparent",
                      }}
                    >
                      {w.word}
                    </span>
                  );
                })}
              </p>
            ) : (
              <p className={isActive ? "font-bold text-white" : "font-medium text-zinc-300"}>{line.text}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
