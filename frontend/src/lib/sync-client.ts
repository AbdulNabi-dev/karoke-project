import type { PlaybackStateMessage } from "@/lib/types";

export interface ClockSample {
  rttMs: number;
  offsetMs: number; // serverTsMs - clientMidMs
}

/**
 * Computes an NTP-style clock offset estimate from a ping/pong round trip.
 * server_time ≈ client_time + offsetMs
 */
export function computeClockSample(
  clientSendMs: number,
  clientRecvMs: number,
  serverTsMs: number,
): ClockSample {
  const rttMs = Math.max(0, clientRecvMs - clientSendMs);
  const clientMidMs = clientSendMs + rttMs / 2;
  return { rttMs, offsetMs: serverTsMs - clientMidMs };
}

/**
 * Selects the offset from the lowest-RTT sample in a rolling window,
 * minimizing asymmetric Wi-Fi jitter spikes.
 */
export function pickBestClockOffset(samples: ClockSample[]): number {
  if (!samples.length) return 0;
  let best = samples[0];
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].rttMs < best.rttMs) best = samples[i];
  }
  return best.offsetMs;
}

/**
 * Computes the current authoritative playback position (ms) from an anchor
 * message and the estimated server clock offset.
 */
export function extrapolateSongPositionMs(
  anchor: Pick<PlaybackStateMessage, "playing" | "pos_ms" | "server_ts_ms" | "rate">,
  clientNowMs: number,
  clockOffsetMs: number,
): number {
  if (!anchor.playing) return Math.max(0, anchor.pos_ms);
  const estimatedServerNowMs = clientNowMs + clockOffsetMs;
  const elapsedMs = Math.max(0, estimatedServerNowMs - anchor.server_ts_ms);
  return Math.max(0, anchor.pos_ms + elapsedMs * (anchor.rate || 1));
}

export interface SyncClientOptions {
  wsUrl: string;
  onMessage: (msg: Record<string, unknown>) => void;
  onOpen?: () => void;
  onStatusChange?: (status: "connecting" | "connected" | "disconnected") => void;
  onClockStats?: (stats: { offsetMs: number; rttMs: number }) => void;
}

export class SyncWebSocketClient {
  private ws: WebSocket | null = null;
  private samples: ClockSample[] = [];
  private offsetMs = 0;
  private lastRttMs = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedManually = false;

  constructor(private readonly opts: SyncClientOptions) {}

  public getOffsetMs(): number {
    return this.offsetMs;
  }

  public getLastRttMs(): number {
    return this.lastRttMs;
  }

  public connect(): void {
    this.closedManually = false;
    this.opts.onStatusChange?.("connecting");
    try {
      this.ws = new WebSocket(this.opts.wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.opts.onStatusChange?.("connected");
      this.opts.onOpen?.();
      // Run rapid initial clock calibration burst
      this.sendPing();
      setTimeout(() => this.sendPing(), 250);
      setTimeout(() => this.sendPing(), 600);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.sendPing(), 15000);
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        if (msg.type === "SYNC_PONG" && typeof msg.client_send_ms === "number" && typeof msg.server_ts_ms === "number") {
          const sample = computeClockSample(msg.client_send_ms, Date.now(), msg.server_ts_ms);
          this.samples.push(sample);
          if (this.samples.length > 8) this.samples.shift();
          this.offsetMs = pickBestClockOffset(this.samples);
          this.lastRttMs = sample.rttMs;
          this.opts.onClockStats?.({ offsetMs: this.offsetMs, rttMs: this.lastRttMs });
          return;
        }
        this.opts.onMessage(msg);
      } catch {
        // ignore malformed frames
      }
    };

    this.ws.onclose = () => {
      this.opts.onStatusChange?.("disconnected");
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (!this.closedManually) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public sendPing(): void {
    this.send({ type: "SYNC_PING", client_send_ms: Date.now() });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.closedManually) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 2000);
  }

  public close(): void {
    this.closedManually = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.pingTimer = null;
    this.reconnectTimer = null;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
