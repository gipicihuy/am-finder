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
        const res = await fetch(fallbackAudioUrl);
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
        // Optional fallback
      }
    }
    return this.tracks.length > 0;
  }

  public hasAudio(): boolean {
    return this.tracks.length > 0;
  }

  public async playFrom(timeMs: number) {
    if (this.disposed || !this.ctx || this.tracks.length === 0) return;
    this.stop();
    if (this.ctx.state === "suspended") {
      await this.ctx.resume().catch(() => {});
    }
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
