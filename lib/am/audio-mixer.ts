import type { AmAudioTrack } from "./types";

interface DecodedTrack {
  track: AmAudioTrack;
  buffer: AudioBuffer;
}

export class AmAudioMixer {
  private ctx: AudioContext | null = null;
  private tracks: DecodedTrack[] = [];
  private activeSources: AudioBufferSourceNode[] = [];
  private disposed = false;
  private muted = false;
  private playSeq = 0;

  public async loadTracks(
    audioTracks: AmAudioTrack[],
    assets: Record<string, { mime: string; dataUrl: string }>,
    fallbackAudioUrl?: string | null,
  ): Promise<boolean> {
    if (typeof window === "undefined") return false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) this.ctx = new AudioCtx();

    this.tracks = [];
    for (const tr of audioTracks) {
      const refName = tr.src.replace(/^amproj:/, "").split("/").pop() || tr.src;
      const asset = assets[refName] || assets[tr.src];
      if (!asset?.dataUrl) continue;
      try {
        const res = await fetch(asset.dataUrl);
        const arr = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(arr);
        this.tracks.push({ track: tr, buffer: buf });
      } catch {
        // Ignore individual corrupt audio asset
      }
    }

    if (this.tracks.length === 0 && fallbackAudioUrl) {
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 4500);
        const res = await fetch(fallbackAudioUrl, { signal: ac.signal }).finally(() => clearTimeout(timer));
        if (res.ok) {
          const arr = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(arr);
          this.tracks.push({
            track: {
              id: "fallback-audio",
              label: "Sound",
              src: fallbackAudioUrl,
              startTime: 0,
              endTime: Math.round(buf.duration * 1000),
              inTime: 0,
              gain: 1,
            },
            buffer: buf,
          });
        }
      } catch {
        // Optional fallback (may be blocked by CORS on external CDN)
      }
    }
    return this.tracks.length > 0;
  }

  public hasAudio(): boolean {
    return this.tracks.length > 0;
  }

  public isSuspended(): boolean {
    return Boolean(this.ctx && this.ctx.state === "suspended");
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.stop();
    }
  }

  public async unlock(): Promise<void> {
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") {
      await this.ctx.resume().catch(() => {});
    }
  }

  public async playFrom(timeMs: number) {
    const seq = ++this.playSeq;
    this.stopSourcesOnly();
    if (this.disposed || this.muted || !this.ctx || this.tracks.length === 0) return;

    if (this.ctx.state === "suspended") {
      await this.ctx.resume().catch(() => {});
    }
    if (seq !== this.playSeq || this.disposed || this.muted || !this.ctx) return;
    if (this.ctx.state === "suspended") return;

    // Ensure no stale sources exist before starting new batch
    this.stopSourcesOnly();
    const now = this.ctx.currentTime;

    for (const { track, buffer } of this.tracks) {
      if (timeMs >= track.endTime) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const gainNode = this.ctx.createGain();
      gainNode.gain.value = Math.max(0, Math.min(2, track.gain));
      src.connect(gainNode);
      gainNode.connect(this.ctx.destination);

      const delaySec = Math.max(0, (track.startTime - timeMs) / 1000);
      const offsetSec = Math.max(0, (Math.max(0, timeMs - track.startTime) + track.inTime) / 1000);
      const durSec = Math.max(0.01, (track.endTime - Math.max(timeMs, track.startTime)) / 1000);
      if (offsetSec < buffer.duration) {
        src.start(now + delaySec, offsetSec, Math.min(durSec, buffer.duration - offsetSec));
        this.activeSources.push(src);
      }
    }
  }

  public stop() {
    this.playSeq += 1;
    this.stopSourcesOnly();
  }

  private stopSourcesOnly() {
    for (const s of this.activeSources) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
  }

  public async renderOfflineMix(totalTimeMs: number, sampleRate = 48000): Promise<AudioBuffer | null> {
    if (this.tracks.length === 0) return null;
    const totalSamples = Math.max(1, Math.ceil((totalTimeMs / 1000) * sampleRate));
    const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

    for (const { track, buffer } of this.tracks) {
      const src = offline.createBufferSource();
      src.buffer = buffer;
      const gainNode = offline.createGain();
      gainNode.gain.value = Math.max(0, Math.min(2, track.gain));
      src.connect(gainNode);
      gainNode.connect(offline.destination);
      const startSec = Math.max(0, track.startTime / 1000);
      const offsetSec = Math.max(0, track.inTime / 1000);
      const durSec = Math.max(0.01, (track.endTime - track.startTime) / 1000);
      if (offsetSec < buffer.duration) {
        src.start(startSec, offsetSec, Math.min(durSec, buffer.duration - offsetSec));
      }
    }
    return offline.startRendering();
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.tracks = [];
  }
}
