"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUi } from "@/components/LocaleProvider";
import type { DemoRenderTarget } from "@/components/DemoRenderContext";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";
import { AmAudioMixer } from "@/lib/am/audio-mixer";
import { exportPresetVideo, type ExportResolution } from "@/lib/am/exporter";
import { parseAmSceneXml } from "@/lib/am/parser";
import type { AmParsedProject } from "@/lib/am/types";
import { AmWebGLRenderer, type SlotMediaSource } from "@/lib/am/webgl-renderer";

const MAX_SLOT_IMAGE_MB = 20;
const MAX_SLOT_VIDEO_MB = 50;

function formatTimeMs(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

async function loadMediaSourceFromUrl(
  url: string,
  mimeHint?: string | null,
): Promise<{ source: SlotMediaSource; previewUrl: string }> {
  const isVideo = Boolean(mimeHint?.startsWith("video/"));
  if (isVideo) {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("Gagal memuat video slot"));
    });
    return {
      source: {
        kind: "video",
        element: video,
        width: video.videoWidth || 720,
        height: video.videoHeight || 1280,
      },
      previewUrl: url,
    };
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Gagal memuat gambar slot"));
  });
  return {
    source: {
      kind: "image",
      element: img,
      width: img.naturalWidth || 720,
      height: img.naturalHeight || 1280,
    },
    previewUrl: url,
  };
}

export function DemoWebRendererModal({
  target,
  onClose,
}: {
  target: DemoRenderTarget;
  onClose: () => void;
}) {
  const ui = useUi();
  const wr = ui.webRender;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<AmWebGLRenderer | null>(null);
  const audioMixerRef = useRef<AmAudioMixer | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playStartTimeMsRef = useRef<number>(0);
  const timeMsRef = useRef<number>(0);
  const objectUrlsRef = useRef<string[]>([]);
  const exportAbortRef = useRef<AbortController | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [project, setProject] = useState<AmParsedProject | null>(null);
  const [slotPreviews, setSlotPreviews] = useState<Record<string, string>>({});
  const [slotError, setSlotError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [resolution, setResolution] = useState<ExportResolution>("720p");
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportNote, setExportNote] = useState("");

  // Load & parse preset via secured server route
  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();

    (async () => {
      try {
        setLoading(true);
        setLoadError("");
        const token = await getSecurityToken();
        const apiUrl = withSecurityToken(
          `/api/preset-data?url=${encodeURIComponent(target.preset.url)}&type=${encodeURIComponent(target.preset.type)}`,
          token,
        );
        const res = await fetch(apiUrl, { signal: ac.signal });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error || wr.loadError);
        }
        if (cancelled) return;

        const parsed = parseAmSceneXml(json.xml, json.assets || {});
        setProject(parsed);

        const initialPreviews: Record<string, string> = {};
        for (const slot of parsed.mediaSlots) {
          if (slot.defaultDataUrl) {
            initialPreviews[slot.slotId] = slot.defaultDataUrl;
          }
        }
        setSlotPreviews(initialPreviews);
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException && err.name === "AbortError")) {
          setLoadError(err instanceof Error ? err.message : wr.loadError);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [target.preset.url, target.preset.type, wr.loadError]);

  // Initialize WebGL renderer + default embedded assets + audio mixer
  useEffect(() => {
    if (!project || !canvasRef.current) return;
    let disposed = false;

    const previewW = Math.min(720, project.scene.width);
    const previewH = Math.round((previewW / project.scene.width) * project.scene.height);
    const renderer = new AmWebGLRenderer(canvasRef.current, previewW, previewH);
    rendererRef.current = renderer;

    const audioMixer = new AmAudioMixer();
    audioMixerRef.current = audioMixer;

    (async () => {
      for (const slot of project.mediaSlots) {
        if (disposed || !slot.defaultDataUrl) continue;
        try {
          const { source } = await loadMediaSourceFromUrl(slot.defaultDataUrl, slot.defaultMime);
          if (!disposed) renderer.setSlotMedia(slot.slotId, source);
        } catch {
          // Skip broken embedded asset
        }
      }
      await audioMixer.loadTracks(project.scene.audioTracks, project.assets, target.fallbackAudioUrl);
      if (!disposed) {
        renderer.render(project, 0);
        const prefersReduced =
          typeof window !== "undefined" &&
          window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (!prefersReduced) {
          playStartTimeMsRef.current = 0;
          playStartWallRef.current = performance.now();
          setPlaying(true);
        }
      }
    })();

    return () => {
      disposed = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (exportAbortRef.current) exportAbortRef.current.abort();
      audioMixer.dispose();
      renderer.dispose();
      rendererRef.current = null;
      audioMixerRef.current = null;
    };
  }, [project, target.fallbackAudioUrl]);

  // Cleanup created object URLs on unmount
  useEffect(() => {
    return () => {
      for (const u of objectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      objectUrlsRef.current = [];
    };
  }, []);

  // Cancel export if tab closes mid-export
  useEffect(() => {
    const onUnload = () => {
      if (exportAbortRef.current) exportAbortRef.current.abort();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  // Playback loop (only runs rAF when playing)
  useEffect(() => {
    if (!playing || !project || !rendererRef.current || exporting) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      audioMixerRef.current?.stop();
      rendererRef.current?.syncVideosLive(timeMsRef.current, false);
      return;
    }

    const totalMs = Math.max(500, project.scene.totalTime);
    playStartTimeMsRef.current = timeMsRef.current;
    playStartWallRef.current = performance.now();
    void audioMixerRef.current?.playFrom(timeMsRef.current);
    rendererRef.current.syncVideosLive(timeMsRef.current, true);

    const tick = (now: number) => {
      if (!rendererRef.current) return;
      const elapsed = now - playStartWallRef.current;
      let nextMs = playStartTimeMsRef.current + elapsed;
      if (nextMs >= totalMs) {
        nextMs = nextMs % totalMs;
        playStartTimeMsRef.current = nextMs;
        playStartWallRef.current = now;
        void audioMixerRef.current?.playFrom(nextMs);
      }
      timeMsRef.current = nextMs;
      setCurrentMs(nextMs);
      rendererRef.current.render(project, nextMs);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      audioMixerRef.current?.stop();
    };
  }, [playing, project, exporting]);

  const handleSeek = useCallback(
    (nextMs: number) => {
      if (!project || !rendererRef.current) return;
      timeMsRef.current = nextMs;
      setCurrentMs(nextMs);
      if (playing) {
        playStartTimeMsRef.current = nextMs;
        playStartWallRef.current = performance.now();
        void audioMixerRef.current?.playFrom(nextMs);
      } else {
        rendererRef.current.syncVideosLive(nextMs, false);
      }
      rendererRef.current.render(project, nextMs);
    },
    [project, playing],
  );

  const handlePickSlotFile = async (slotId: string, file: File | null) => {
    if (!file || !project || !rendererRef.current) return;
    setSlotError("");
    const isVideo = file.type.startsWith("video/");
    const maxMb = isVideo ? MAX_SLOT_VIDEO_MB : MAX_SLOT_IMAGE_MB;
    if (file.size > maxMb * 1024 * 1024) {
      setSlotError(wr.fileTooLarge.replace("{max}", String(maxMb)));
      return;
    }

    const objUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(objUrl);
    try {
      const { source, previewUrl } = await loadMediaSourceFromUrl(objUrl, file.type);
      rendererRef.current.setSlotMedia(slotId, source);
      setSlotPreviews((prev) => ({ ...prev, [slotId]: previewUrl }));
      rendererRef.current.render(project, timeMsRef.current);
    } catch (err) {
      setSlotError(err instanceof Error ? err.message : wr.loadError);
    }
  };

  const handleExport = async () => {
    if (!project || !rendererRef.current || !canvasRef.current || !audioMixerRef.current || exporting) {
      return;
    }
    setPlaying(false);
    setExporting(true);
    setExportPct(0);
    setExportNote("");
    const ac = new AbortController();
    exportAbortRef.current = ac;

    try {
      const result = await exportPresetVideo({
        project,
        renderer: rendererRef.current,
        canvas: canvasRef.current,
        audioMixer: audioMixerRef.current,
        resolution,
        onProgress: setExportPct,
        signal: ac.signal,
      });

      const ext = result.mime.includes("mp4") ? "mp4" : "webm";
      const safeTitle = (project.scene.title || "preset")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 40);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeTitle}_${resolution}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportNote(result.fallbackNote || wr.exportDone);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setExportNote(wr.exportAborted);
      } else {
        setExportNote(err instanceof Error ? err.message : wr.loadError);
      }
    } finally {
      exportAbortRef.current = null;
      setExporting(false);
      // Restore preview canvas size
      if (rendererRef.current && project) {
        const previewW = Math.min(720, project.scene.width);
        const previewH = Math.round((previewW / project.scene.width) * project.scene.height);
        rendererRef.current.resize(previewW, previewH);
        rendererRef.current.render(project, timeMsRef.current);
      }
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const totalMs = project ? Math.max(500, project.scene.totalTime) : 5000;

  return (
    <div
      className="web-render-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={wr.title}
    >
      <header className="web-render-header">
        <div className="web-render-title-group">
          <h2 className="web-render-title">{project?.scene.title || wr.title}</h2>
          {target.creatorHandle ? (
            <p className="web-render-credit">
              {wr.creatorCredit}: <strong>{target.creatorHandle}</strong>
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className="web-render-close"
          onClick={onClose}
          aria-label={wr.close}
        >
          {wr.close}
        </button>
      </header>

      {loading ? (
        <div className="web-render-state" role="status">
          <p>{wr.loading}</p>
        </div>
      ) : loadError ? (
        <div className="web-render-state web-render-error" role="alert">
          <p>{loadError}</p>
        </div>
      ) : project ? (
        <div className="web-render-body">
          <div className="web-render-stage-col">
            <div
              className="web-render-canvas-wrap"
              style={{
                aspectRatio: `${project.scene.width} / ${project.scene.height}`,
              }}
            >
              <canvas ref={canvasRef} className="web-render-canvas" />
            </div>

            <div className="web-render-controls">
              <button
                type="button"
                className="web-render-play-btn"
                onClick={() => setPlaying((p) => !p)}
                disabled={exporting}
                aria-label={playing ? wr.pause : wr.play}
              >
                {playing ? wr.pause : wr.play}
              </button>
              <input
                type="range"
                className="web-render-seek"
                min={0}
                max={totalMs}
                step={16}
                value={Math.min(totalMs, Math.round(currentMs))}
                onChange={(e) => handleSeek(Number(e.target.value))}
                disabled={exporting}
                aria-label={wr.seek}
              />
              <span className="web-render-time">
                {formatTimeMs(currentMs)} / {formatTimeMs(totalMs)}
              </span>
            </div>

            <div className="web-render-export-bar">
              <label className="web-render-res-label">
                <span>{wr.resolution}</span>
                <select
                  className="web-render-res-select"
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as ExportResolution)}
                  disabled={exporting}
                >
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                  <option value="original">
                    {wr.resOriginal} ({project.scene.width}x{project.scene.height})
                  </option>
                </select>
              </label>

              {exporting ? (
                <button
                  type="button"
                  className="web-render-export-btn web-render-cancel-btn"
                  onClick={() => exportAbortRef.current?.abort()}
                >
                  {wr.cancelExport} ({exportPct}%)
                </button>
              ) : (
                <button
                  type="button"
                  className="web-render-export-btn"
                  onClick={handleExport}
                >
                  {wr.exportBtn}
                </button>
              )}
            </div>

            {exporting ? (
              <p className="web-render-note" role="status">
                {wr.exporting.replace("{pct}", String(exportPct))}
              </p>
            ) : exportNote ? (
              <p className="web-render-note" role="status">
                {exportNote}
              </p>
            ) : null}
          </div>

          <aside className="web-render-sidebar">
            {project.unsupportedEffects.length > 0 ? (
              <div className="web-render-warning" role="alert">
                <strong>
                  {wr.unsupportedTitle.replace("{count}", String(project.unsupportedEffects.length))}
                </strong>
                <ul className="web-render-unsupported-list">
                  {project.unsupportedEffects.map((id) => (
                    <li key={id}>{id.replace(/^com\.alightcreative\.(?:effects\.)?/, "")}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <h3 className="web-render-slots-title">
              {wr.slotsTitle.replace("{count}", String(project.mediaSlots.length))}
            </h3>
            {slotError ? (
              <p className="web-render-slot-err" role="alert">
                {slotError}
              </p>
            ) : null}

            {project.mediaSlots.length === 0 ? (
              <p className="web-render-empty">{wr.noSlots}</p>
            ) : (
              <ul className="web-render-slots-list">
                {project.mediaSlots.map((slot, idx) => {
                  const preview = slotPreviews[slot.slotId];
                  return (
                    <li key={slot.slotId} className="web-render-slot-item">
                      <div className="web-render-slot-thumb">
                        {preview ? (
                          <img src={preview} alt={slot.label} />
                        ) : (
                          <span>#{idx + 1}</span>
                        )}
                      </div>
                      <div className="web-render-slot-info">
                        <span className="web-render-slot-name">{slot.label}</span>
                        <span className="web-render-slot-meta">
                          {formatTimeMs(slot.firstStartTime)} - {formatTimeMs(slot.firstEndTime)}
                        </span>
                      </div>
                      <label className="web-render-slot-pick">
                        {preview ? wr.replaceMedia : wr.pickMedia}
                        <input
                          type="file"
                          accept="image/*,video/*"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            void handlePickSlotFile(slot.slotId, f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
