"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useUi } from "@/components/LocaleProvider";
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
      const timer = setTimeout(() => reject(new Error("Video slot timeout")), 4500);
      video.onloadeddata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error("Gagal memuat video slot")); };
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

export function DemoWebRendererPage() {
  const ui = useUi();
  const wr = ui.webRender;
  const router = useRouter();
  const searchParams = useSearchParams();

  const presetUrl = searchParams.get("url") || "";
  const presetType = searchParams.get("type") === "xml" ? "xml" : "5mb";
  const creatorHandle = searchParams.get("creator") || "";
  const fallbackAudioUrl = searchParams.get("audio") || "";

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<AmWebGLRenderer | null>(null);
  const audioMixerRef = useRef<AmAudioMixer | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playStartTimeMsRef = useRef<number>(0);
  const timeMsRef = useRef<number>(0);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const seekInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const exportAbortRef = useRef<AbortController | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [project, setProject] = useState<AmParsedProject | null>(null);
  const [slotPreviews, setSlotPreviews] = useState<Record<string, string>>({});
  const [slotError, setSlotError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const [audioMuted, setAudioMuted] = useState(false);
  const [resolution, setResolution] = useState<ExportResolution>("720p");
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportNote, setExportNote] = useState("");

  useEffect(() => {
    if (!presetUrl) {
      setLoading(false);
      setLoadError(wr.loadError);
      return;
    }
    let cancelled = false;
    let timedOut = false;
    const ac = new AbortController();
    // Jangan biarkan halaman menggantung selamanya di "Memuat preset…" saat
    // handshake atau unduhan preset macet.
    const timeout = setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, 45_000);

    setLoading(true);
    setLoadError("");
    setProject(null);

    (async () => {
      try {
        const token = await getSecurityToken(ac.signal);
        if (cancelled) return;
        const apiUrl = withSecurityToken(
          `/api/preset-data?url=${encodeURIComponent(presetUrl)}&type=${encodeURIComponent(presetType)}`,
          token,
        );
        const res = await fetch(apiUrl, { signal: ac.signal });
        const raw = await res.text();
        let json: {
          ok?: boolean;
          error?: string;
          xml?: string;
          assets?: Record<string, { mime: string; dataUrl: string }>;
        };
        try {
          json = JSON.parse(raw);
        } catch {
          throw new Error(`${wr.loadError} (HTTP ${res.status})`);
        }
        if (!res.ok || !json.ok || !json.xml) {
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
        if (cancelled) return;
        if (timedOut) {
          setLoadError(wr.loadTimeout);
        } else if (!(err instanceof DOMException && err.name === "AbortError")) {
          setLoadError(err instanceof Error ? err.message : wr.loadError);
        }
      } finally {
        clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      ac.abort();
    };
  }, [presetUrl, presetType, wr.loadError, wr.loadTimeout, loadAttempt]);

  useEffect(() => {
    if (!project || !canvasRef.current) return;
    let disposed = false;

    // Batasi ukuran FBO preview: VRAM Android terbatas, dan context lost paling
    // sering terjadi saat resolusi render terlalu besar.
    const MAX_PREVIEW_W = 540;
    const MAX_PREVIEW_H = 960;
    let previewW = Math.min(720, project.scene.width);
    let previewH = Math.round((previewW / project.scene.width) * project.scene.height);
    const shrink = Math.min(1, MAX_PREVIEW_W / previewW, MAX_PREVIEW_H / previewH);
    if (shrink < 1) {
      previewW = Math.max(1, Math.round(previewW * shrink));
      previewH = Math.max(1, Math.round(previewH * shrink));
    }
    let renderer: AmWebGLRenderer;
    try {
      renderer = new AmWebGLRenderer(canvasRef.current, previewW, previewH);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : wr.loadError);
      return;
    }
    rendererRef.current = renderer;

    const audioMixer = new AmAudioMixer();
    audioMixerRef.current = audioMixer;

    (async () => {
      await Promise.all(
        project.mediaSlots.map(async (slot) => {
          if (disposed || !slot.defaultDataUrl) return;
          try {
            const { source } = await loadMediaSourceFromUrl(slot.defaultDataUrl, slot.defaultMime);
            if (!disposed) {
              renderer.setSlotMedia(slot.slotId, source);
              renderer.render(project, timeMsRef.current);
            }
          } catch {
            // Skip broken embedded asset
          }
        }),
      );
      if (disposed) return;

      // Render frame 0 with loaded default media, then start playback immediately
      renderer.render(project, 0);
      playStartTimeMsRef.current = 0;
      playStartWallRef.current = performance.now();
      setPlaying(true);

      const loadedAudio = await audioMixer.loadTracks(project.scene.audioTracks, project.assets, fallbackAudioUrl || null);
      if (!disposed) {
        setHasAudio(loadedAudio);
        if (loadedAudio && !audioMixer.isMuted()) {
          await audioMixer.unlock();
          void audioMixer.playFrom(timeMsRef.current);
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
  }, [project, fallbackAudioUrl]);

  useEffect(() => {
    return () => {
      for (const u of objectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      objectUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const onUnload = () => {
      if (exportAbortRef.current) exportAbortRef.current.abort();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  // Auto-unlock Web Audio on first user gesture anywhere if browser blocked autoplay
  useEffect(() => {
    const onFirstGesture = () => {
      const mixer = audioMixerRef.current;
      if (!mixer || !mixer.hasAudio() || mixer.isMuted()) return;
      if (mixer.isSuspended()) {
        void mixer.unlock().then(() => {
          if (playing && !mixer.isMuted() && !mixer.isSuspended()) {
            void mixer.playFrom(timeMsRef.current);
          }
        });
      }
    };
    window.addEventListener("pointerdown", onFirstGesture, { passive: true });
    return () => window.removeEventListener("pointerdown", onFirstGesture);
  }, [playing]);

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
      if (timeLabelRef.current) {
        timeLabelRef.current.textContent = `${formatTimeMs(nextMs)} · ${formatTimeMs(totalMs)}`;
      }
      if (seekInputRef.current) {
        seekInputRef.current.value = String(Math.min(totalMs, Math.round(nextMs)));
      }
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

  const handleToggleAudio = useCallback(async () => {
    const mixer = audioMixerRef.current;
    if (!mixer || !hasAudio) return;
    await mixer.unlock();
    if (audioMuted || mixer.isSuspended()) {
      mixer.setMuted(false);
      setAudioMuted(false);
      if (playing) {
        void mixer.playFrom(timeMsRef.current);
      }
    } else {
      mixer.setMuted(true);
      setAudioMuted(true);
    }
  }, [audioMuted, hasAudio, playing]);

  const handleTogglePlay = useCallback(async () => {
    const mixer = audioMixerRef.current;
    if (mixer) {
      await mixer.unlock();
      if (!audioMuted && mixer.isMuted()) {
        mixer.setMuted(false);
      }
    }
    setPlaying((p) => !p);
  }, [audioMuted]);

  const handleSeek = useCallback(
    (nextMs: number) => {
      if (!project || !rendererRef.current) return;
      const total = Math.max(500, project.scene.totalTime);
      timeMsRef.current = nextMs;
      if (timeLabelRef.current) {
        timeLabelRef.current.textContent = `${formatTimeMs(nextMs)} · ${formatTimeMs(total)}`;
      }
      if (seekInputRef.current) {
        seekInputRef.current.value = String(Math.min(total, Math.round(nextMs)));
      }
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
      if (rendererRef.current && project) {
        const previewW = Math.min(720, project.scene.width);
        const previewH = Math.round((previewW / project.scene.width) * project.scene.height);
        rendererRef.current.resize(previewW, previewH);
        rendererRef.current.render(project, timeMsRef.current);
      }
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/demo-nav");
    }
  };

  const totalMs = project ? Math.max(500, project.scene.totalTime) : 5000;

  return (
    <section className="web-render-page" aria-label={wr.title}>
      <header className="web-render-header">
        <button
          type="button"
          className="web-render-close"
          onClick={handleBack}
          aria-label={wr.close}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
        <div className="web-render-title-group">
          <h1 className="web-render-title">{project?.scene.title || wr.title}</h1>
          {creatorHandle ? (
            <p className="web-render-credit">{creatorHandle}</p>
          ) : null}
        </div>
        {project ? (
          <div className="web-render-header-actions">
            <select
              className="web-render-res-select"
              value={resolution}
              onChange={(e) => setResolution(e.target.value as ExportResolution)}
              disabled={exporting}
              aria-label={wr.resolution}
            >
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
              <option value="original">{wr.resOriginal}</option>
            </select>
            {exporting ? (
              <button
                type="button"
                className="web-render-export-btn web-render-cancel-btn"
                onClick={() => exportAbortRef.current?.abort()}
              >
                {exportPct}%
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
        ) : null}
      </header>

      {loading ? (
        <div className="web-render-state" role="status">
          <p>{wr.loading}</p>
        </div>
      ) : loadError ? (
        <div className="web-render-state web-render-error" role="alert">
          <div>
            <p>{loadError}</p>
            {presetUrl ? (
              <button
                type="button"
                className="web-render-export-btn web-render-retry-btn"
                onClick={() => setLoadAttempt((n) => n + 1)}
              >
                {wr.retry}
              </button>
            ) : null}
          </div>
        </div>
      ) : project ? (
        <div className="web-render-studio">
          <div className="web-render-stage-col">
            <div
              className="web-render-canvas-wrap"
              style={{
                aspectRatio: `${project.scene.width} / ${project.scene.height}`,
              }}
            >
              <canvas ref={canvasRef} className="web-render-canvas" />
            </div>
          </div>

          <div className="web-render-dock">
            <input
              ref={seekInputRef}
              type="range"
              className="web-render-seek"
              min={0}
              max={totalMs}
              step={16}
              defaultValue={0}
              onChange={(e) => handleSeek(Number(e.target.value))}
              disabled={exporting}
              aria-label={wr.seek}
            />

            <div className="web-render-controls">
              <span ref={timeLabelRef} className="web-render-time">
                {formatTimeMs(0)} &middot; {formatTimeMs(totalMs)}
              </span>
              <button
                type="button"
                className="web-render-play-btn"
                onClick={() => void handleTogglePlay()}
                disabled={exporting}
                aria-label={playing ? wr.pause : wr.play}
              >
                {playing ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M8 5.5v13l11-6.5-11-6.5Z" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                className="web-render-audio-btn"
                onClick={() => void handleToggleAudio()}
                disabled={!hasAudio || exporting}
                aria-label={audioMuted ? "Unmute" : "Mute"}
              >
                {audioMuted || !hasAudio ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                    <path d="m22 9-6 6M16 9l6 6" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 5 6 9H2v6h4l5 4V5Z" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                )}
              </button>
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

            {slotError ? (
              <p className="web-render-slot-err" role="alert">
                {slotError}
              </p>
            ) : null}

            {project.mediaSlots.length === 0 ? (
              <p className="web-render-empty">{wr.noSlots}</p>
            ) : (
              <div className="web-render-slots-strip" role="list" aria-label={wr.slotsTitle.replace("{count}", String(project.mediaSlots.length))}>
                {project.mediaSlots.map((slot, idx) => {
                  const preview = slotPreviews[slot.slotId];
                  const isVid = Boolean(slot.defaultMime?.startsWith("video/") || preview?.startsWith("data:video/"));
                  return (
                    <label
                      key={slot.slotId}
                      className="web-render-tile"
                      title={slot.label}
                      role="listitem"
                    >
                      <span className="web-render-tile-num">{idx + 1}</span>
                      {preview ? (
                        isVid ? (
                          <video src={preview} muted playsInline preload="metadata" />
                        ) : (
                          <img src={preview} alt={slot.label} />
                        )
                      ) : (
                        <span className="web-render-tile-empty">+</span>
                      )}
                      <span className="web-render-tile-edit" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                      </span>
                      <input
                        type="file"
                        accept="image/*,video/*"
                        className="sr-only"
                        aria-label={`${slot.label} - ${preview ? wr.replaceMedia : wr.pickMedia}`}
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          void handlePickSlotFile(slot.slotId, f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  );
                })}
              </div>
            )}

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
          </div>
        </div>
      ) : null}
    </section>
  );
}
