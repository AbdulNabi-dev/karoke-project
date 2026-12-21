export interface AudioOutputDevice {
  deviceId: string;
  label: string;
}

export interface SinkSupportInfo {
  audioContextSetSinkId: boolean;
  mediaDevicesAvailable: boolean;
}

type AudioContextWithSink = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

export function detectSinkSupport(): SinkSupportInfo {
  if (typeof window === "undefined") {
    return { audioContextSetSinkId: false, mediaDevicesAvailable: false };
  }
  const hasSetSinkId =
    typeof window.AudioContext !== "undefined" &&
    "setSinkId" in window.AudioContext.prototype;
  const hasMediaDevices =
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.enumerateDevices === "function";
  return { audioContextSetSinkId: hasSetSinkId, mediaDevicesAvailable: hasMediaDevices };
}

export async function listAudioOutputDevices(): Promise<AudioOutputDevice[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === "audiooutput")
      .map((d, i) => ({
        deviceId: d.deviceId || `output-${i}`,
        label: d.label || (d.deviceId === "default" ? "System Default Output" : `Output Device ${i + 1}`),
      }));
  } catch {
    return [];
  }
}

/**
 * Authoritative instrumental playback engine backed by Web Audio `AudioContext`.
 *
 * All timing (play, pause, seek, playback speed) is anchored to `ctx.currentTime`
 * so connected mobile lyrics displays stay tightly synchronized over WebSockets.
 */
export class InstrumentalAudioEngine {
  private ctx: AudioContextWithSink | null = null;
  private gainNode: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;

  private playing = false;
  private pausedOffsetSec = 0;
  private startCtxTimeSec = 0;
  private durationSec = 0;

  private volume = 1;
  private muted = false;
  private playbackRate = 1;

  private onEndedCallback?: () => void;

  public onEnded(cb: () => void): void {
    this.onEndedCallback = cb;
  }

  private ensureContext(): AudioContextWithSink {
    if (!this.ctx) {
      this.ctx = new AudioContext() as AudioContextWithSink;
      this.gainNode = this.ctx.createGain();
      this.gainNode.connect(this.ctx.destination);
      this.applyGain();
    }
    return this.ctx;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public getDurationMs(): number {
    return Math.round(this.durationSec * 1000);
  }

  public getCurrentTimeMs(): number {
    if (!this.playing || !this.ctx) {
      return Math.max(0, Math.round(this.pausedOffsetSec * 1000));
    }
    const elapsedSec = Math.max(0, this.ctx.currentTime - this.startCtxTimeSec) * this.playbackRate;
    return Math.min(this.getDurationMs(), Math.round((this.pausedOffsetSec + elapsedSec) * 1000));
  }

  public async loadAudioBuffer(audioData: ArrayBuffer): Promise<{ durationMs: number }> {
    this.stop();
    const ctx = this.ensureContext();
    await ctx.resume();
    const decoded = await ctx.decodeAudioData(audioData.slice(0));
    this.buffer = decoded;
    this.durationSec = decoded.duration;
    this.pausedOffsetSec = 0;
    this.applyGain();
    return { durationMs: this.getDurationMs() };
  }

  private teardownSource(): void {
    if (this.source) {
      this.source.onended = null;
      try {
        this.source.stop();
      } catch {
        // already stopped
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  private startAt(offsetSec: number): void {
    if (!this.buffer) return;
    const ctx = this.ensureContext();
    this.teardownSource();
    const safeOffset = Math.max(0, Math.min(this.durationSec, offsetSec));
    const leadSec = 0.03;
    const when = ctx.currentTime + leadSec;

    if (this.gainNode) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      src.playbackRate.value = this.playbackRate;
      src.connect(this.gainNode);
      src.onended = () => {
        if (this.playing && this.getCurrentTimeMs() >= this.getDurationMs() - 120) {
          this.playing = false;
          this.pausedOffsetSec = 0;
          this.teardownSource();
          this.onEndedCallback?.();
        }
      };
      src.start(when, Math.min(safeOffset, Math.max(0, this.buffer.duration - 0.01)));
      this.source = src;
    }

    this.pausedOffsetSec = safeOffset;
    this.startCtxTimeSec = when;
    this.playing = true;
    this.applyGain();
  }

  public async play(): Promise<void> {
    if (!this.buffer || this.playing) return;
    const ctx = this.ensureContext();
    await ctx.resume();
    this.startAt(this.pausedOffsetSec);
  }

  public pause(): number {
    if (!this.playing) return this.getCurrentTimeMs();
    const posMs = this.getCurrentTimeMs();
    this.pausedOffsetSec = posMs / 1000;
    this.playing = false;
    this.teardownSource();
    return posMs;
  }

  public seek(posMs: number): number {
    const clampedSec = Math.max(0, Math.min(this.durationSec, posMs / 1000));
    this.pausedOffsetSec = clampedSec;
    if (this.playing) {
      this.startAt(clampedSec);
    }
    return Math.round(clampedSec * 1000);
  }

  public stop(): void {
    this.playing = false;
    this.pausedOffsetSec = 0;
    this.teardownSource();
  }

  public setVolume(volume: number, muted = this.muted): void {
    this.volume = Math.max(0, Math.min(1.5, volume));
    this.muted = muted;
    this.applyGain();
  }

  public setPlaybackRate(rate: number): number {
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(rate * 100) / 100));
    if (this.playing && this.ctx) {
      // Re-anchor current offset before changing rate so playhead never jumps
      const currentSec = this.getCurrentTimeMs() / 1000;
      this.pausedOffsetSec = currentSec;
      this.startCtxTimeSec = this.ctx.currentTime;
      this.playbackRate = clamped;
      if (this.source) {
        this.source.playbackRate.setValueAtTime(clamped, this.ctx.currentTime);
      }
    } else {
      this.playbackRate = clamped;
    }
    return clamped;
  }

  private applyGain(): void {
    if (!this.gainNode || !this.ctx) return;
    const target = this.muted ? 0 : this.volume;
    this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  public async setOutputSink(deviceId: string): Promise<boolean> {
    const ctx = this.ensureContext();
    if (typeof ctx.setSinkId === "function") {
      await ctx.setSinkId(deviceId);
      return true;
    }
    return false;
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
