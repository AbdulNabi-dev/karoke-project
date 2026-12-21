import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration } from "@/lib/format";
import {
  computeClockSample,
  extrapolateSongPositionMs,
  pickBestClockOffset,
} from "@/lib/sync-client";

describe("format helpers", () => {
  it("formats durations cleanly", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65_000)).toBe("1:05");
    expect(formatDuration(241_999)).toBe("4:01");
  });

  it("formats bytes cleanly", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("sync clock math", () => {
  it("computes NTP-style offset and picks lowest RTT sample", () => {
    const noisy = computeClockSample(1000, 1200, 1600); // rtt 200, mid 1100, offset 500
    const crisp = computeClockSample(2000, 2020, 2510); // rtt 20, mid 2010, offset 500
    const jittered = computeClockSample(3000, 3150, 3900); // rtt 150, offset 825
    expect(crisp.rttMs).toBe(20);
    expect(pickBestClockOffset([noisy, crisp, jittered])).toBe(500);
  });

  it("extrapolates playing, paused, and variable playback speeds accurately", () => {
    const normal = extrapolateSongPositionMs(
      { playing: true, pos_ms: 10_000, server_ts_ms: 50_000, rate: 1 },
      51_000,
      500,
    );
    expect(normal).toBe(11_500);

    const fast = extrapolateSongPositionMs(
      { playing: true, pos_ms: 10_000, server_ts_ms: 50_000, rate: 1.5 },
      52_000,
      0,
    );
    expect(fast).toBe(13_000);

    const paused = extrapolateSongPositionMs(
      { playing: false, pos_ms: 10_000, server_ts_ms: 50_000, rate: 1.25 },
      60_000,
      500,
    );
    expect(paused).toBe(10_000);
  });
});
