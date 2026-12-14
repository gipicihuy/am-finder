import type { AmAudioMixer } from "./audio-mixer";
import { MinimalMp4Muxer } from "./mp4-muxer";
import type { AmParsedProject } from "./types";
import { AmWebGLRenderer } from "./webgl-renderer";

export type ExportResolution = "720p" | "1080p" | "original";

export interface ExportResult {
  blob: Blob;
  mime: string;
  usedFallback: boolean;
  fallbackNote?: string;
}

export function computeExportDimensions(
  sceneW: number,
  sceneH: number,
  resolution: ExportResolution,
): { width: number; height: number } {
  let w = sceneW;
  let h = sceneH;
  if (resolution !== "original") {
    const shortTarget = resolution === "1080p" ? 1080 : 720;
    const shortSide = Math.min(sceneW, sceneH);
    const ratio = shortTarget / Math.max(1, shortSide);
    w = Math.round(sceneW * ratio);
    h = Math.round(sceneH * ratio);
  }
  // H.264 requires even dimensions
  return {
    width: Math.max(2, w % 2 === 0 ? w : w + 1),
    height: Math.max(2, h % 2 === 0 ? h : h + 1),
  };
}

export async function exportPresetVideo(opts: {
  project: AmParsedProject;
  renderer: AmWebGLRenderer;
  canvas: HTMLCanvasElement;
  audioMixer: AmAudioMixer;
  resolution: ExportResolution;
  onProgress: (pct: number) => void;
  signal: AbortSignal;
}): Promise<ExportResult> {
  const { project, renderer, canvas, audioMixer, resolution, onProgress, signal } = opts;
  const { width, height } = computeExportDimensions(
    project.scene.width,
    project.scene.height,
    resolution,
  );
  const fps = Math.min(60, Math.max(24, project.scene.fps || 30));
  const totalTimeMs = Math.max(500, project.scene.totalTime);
  const totalFrames = Math.max(1, Math.ceil((totalTimeMs / 1000) * fps));
  const frameDurSec = 1 / fps;

  renderer.resize(width, height);

  const hasWebCodecs =
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof AudioEncoder !== "undefined";

  if (hasWebCodecs) {
    try {
      const avcConfig: VideoEncoderConfig = {
        codec: width * height > 921600 ? "avc1.42E028" : "avc1.42E01F",
        width,
        height,
        bitrate: width * height > 921600 ? 6_000_000 : 3_500_000,
        framerate: fps,
        avc: { format: "avc" },
      };
      const support = await VideoEncoder.isConfigSupported(avcConfig);
      if (support.supported) {
        return await exportWithWebCodecs({
          project,
          renderer,
          canvas,
          audioMixer,
          width,
          height,
          fps,
          totalFrames,
          frameDurSec,
          totalTimeMs,
          avcConfig,
          onProgress,
          signal,
        });
      }
    } catch {
      // Fallback to MediaRecorder below
    }
  }

  return await exportWithMediaRecorder({
    project,
    renderer,
    canvas,
    fps,
    totalFrames,
    frameDurSec,
    onProgress,
    signal,
  });
}

function toUint8Array(desc: AllowSharedBufferSource): Uint8Array {
  if (ArrayBuffer.isView(desc)) {
    return new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength);
  }
  return new Uint8Array(desc);
}

export async function exportWithWebCodecsFallbackNotice() {}

async function exportWithWebCodecs(opts: {
  project: AmParsedProject;
  renderer: AmWebGLRenderer;
  canvas: HTMLCanvasElement;
  audioMixer: AmAudioMixer;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  frameDurSec: number;
  totalTimeMs: number;
  avcConfig: VideoEncoderConfig;
  onProgress: (pct: number) => void;
  signal: AbortSignal;
}): Promise<ExportResult> {
  const {
    project,
    renderer,
    canvas,
    audioMixer,
    width,
    height,
    totalFrames,
    frameDurSec,
    totalTimeMs,
    avcConfig,
    onProgress,
    signal,
  } = opts;

  const sampleRate = 48000;
  const muxer = new MinimalMp4Muxer({ width, height, audioSampleRate: sampleRate, audioChannels: 2 });

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) {
        muxer.setAvcDecoderConfig(toUint8Array(meta.decoderConfig.description));
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      muxer.addVideoSample(data, frameDurSec, chunk.type === "key");
    },
    error: (err) => {
      throw err;
    },
  });
  videoEncoder.configure(avcConfig);

  // Render & encode frames deterministically
  for (let i = 0; i < totalFrames; i++) {
    if (signal.aborted) {
      videoEncoder.close();
      throw new DOMException("Export aborted", "AbortError");
    }
    const timeMs = i * frameDurSec * 1000;
    await renderer.seekVideos(timeMs);
    renderer.render(project, timeMs);

    const frame = new VideoFrame(canvas, {
      timestamp: Math.round(i * frameDurSec * 1_000_000),
      duration: Math.round(frameDurSec * 1_000_000),
    });
    videoEncoder.encode(frame, { keyFrame: i % 30 === 0 });
    frame.close();

    if (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 8));
    }
    onProgress(Math.min(85, Math.round(((i + 1) / totalFrames) * 85)));
  }

  await videoEncoder.flush();
  videoEncoder.close();

  // Encode audio if preset or fallback audio exists
  const audioBuffer = await audioMixer.renderOfflineMix(totalTimeMs, sampleRate);
  if (audioBuffer && !signal.aborted) {
    try {
      const aacCfg: AudioEncoderConfig = {
        codec: "mp4a.40.2",
        sampleRate,
        numberOfChannels: 2,
        bitrate: 128_000,
      };
      const aacSup = await AudioEncoder.isConfigSupported(aacCfg);
      if (aacSup.supported) {
        const audioEncoder = new AudioEncoder({
          output: (chunk, meta) => {
            if (meta?.decoderConfig?.description) {
              muxer.setAudioSpecificConfig(toUint8Array(meta.decoderConfig.description));
            }
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            muxer.addAudioSample(data, (chunk.duration ?? 21333) / 1_000_000);
          },
          error: () => {},
        });
        audioEncoder.configure(aacCfg);

        const ch0 = audioBuffer.getChannelData(0);
        const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
        const chunkFrames = 1024;
        for (let off = 0; off < audioBuffer.length; off += chunkFrames) {
          if (signal.aborted) break;
          const count = Math.min(chunkFrames, audioBuffer.length - off);
          const planar = new Float32Array(count * 2);
          planar.set(ch0.subarray(off, off + count), 0);
          planar.set(ch1.subarray(off, off + count), count);
          const audioData = new AudioData({
            format: "f32-planar",
            sampleRate,
            numberOfFrames: count,
            numberOfChannels: 2,
            timestamp: Math.round((off / sampleRate) * 1_000_000),
            data: planar,
          });
          audioEncoder.encode(audioData);
          audioData.close();
        }
        await audioEncoder.flush();
        audioEncoder.close();
      }
    } catch {
      // Proceed with video-only MP4 if AAC encoder rejects on specific device
    }
  }

  if (signal.aborted) throw new DOMException("Export aborted", "AbortError");
  onProgress(100);
  return {
    blob: muxer.finalize(),
    mime: "video/mp4",
    usedFallback: false,
  };
}

async function exportWithMediaRecorder(opts: {
  project: AmParsedProject;
  renderer: AmWebGLRenderer;
  canvas: HTMLCanvasElement;
  fps: number;
  totalFrames: number;
  frameDurSec: number;
  onProgress: (pct: number) => void;
  signal: AbortSignal;
}): Promise<ExportResult> {
  const { project, renderer, canvas, fps, totalFrames, frameDurSec, onProgress, signal } = opts;
  const mime = MediaRecorder.isTypeSupported("video/mp4")
    ? "video/mp4"
    : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    recorder.onerror = () => reject(new Error("MediaRecorder failed"));
  });

  recorder.start();
  for (let i = 0; i < totalFrames; i++) {
    if (signal.aborted) {
      recorder.stop();
      throw new DOMException("Export aborted", "AbortError");
    }
    const timeMs = i * frameDurSec * 1000;
    await renderer.seekVideos(timeMs);
    renderer.render(project, timeMs);
    onProgress(Math.min(98, Math.round(((i + 1) / totalFrames) * 98)));
    await new Promise((r) => setTimeout(r, Math.round(frameDurSec * 1000)));
  }
  recorder.stop();
  const blob = await done;
  onProgress(100);
  return {
    blob,
    mime,
    usedFallback: true,
    fallbackNote: "Browser tidak mendukung WebCodecs H.264; ekspor menggunakan MediaRecorder (tanpa audio ter-mux).",
  };
}
