"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useUi } from "@/components/LocaleProvider";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";

interface LoadedPresetPayload {
  title: string;
  xml: string;
  assets: Record<string, { mime: string; dataUrl: string }>;
}

function extractSceneTitle(xml: string): string {
  const m = xml.match(/<scene\b[^>]*\btitle=["']([^"']*)["']/i);
  if (!m?.[1]) return "Alight Motion Preset";
  return m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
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

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const postedRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [presetData, setPresetData] = useState<LoadedPresetPayload | null>(null);
  const [runtimeReady, setRuntimeReady] = useState(false);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "AMFINDER_RUNTIME_READY") {
        setRuntimeReady(true);
      } else if (d.type === "AMFINDER_PRESET_ERROR" && typeof d.error === "string") {
        setLoadError(d.error);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!presetUrl) {
      setLoading(false);
      setLoadError(wr.loadError);
      return;
    }
    let cancelled = false;
    let timedOut = false;
    const ac = new AbortController();
    const timeout = setTimeout(() => {
      timedOut = true;
      ac.abort();
    }, 45_000);

    setLoading(true);
    setLoadError("");
    setPresetData(null);
    postedRef.current = false;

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

        setPresetData({
          title: extractSceneTitle(json.xml),
          xml: json.xml,
          assets: json.assets || {},
        });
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
  }, [presetUrl, presetType, loadAttempt, wr.loadError, wr.loadTimeout]);

  useEffect(() => {
    if (!runtimeReady || !presetData || postedRef.current) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    postedRef.current = true;
    win.postMessage(
      {
        type: "AMFINDER_LOAD_PRESET",
        xml: presetData.xml,
        assets: presetData.assets,
        audioUrl: fallbackAudioUrl,
        title: presetData.title,
      },
      window.location.origin,
    );
  }, [runtimeReady, presetData, fallbackAudioUrl]);

  return (
    <div className="web-render-page" style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      <header className="web-render-topbar">
        <button
          type="button"
          className="web-render-back"
          onClick={() => {
            if (window.history.length > 1) router.back();
            else router.push("/demo-nav");
          }}
          aria-label={wr.close}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <div className="web-render-title-block">
          <h1 className="web-render-title">{presetData?.title || wr.title}</h1>
          {creatorHandle ? (
            <span className="web-render-creator">
              {wr.creatorCredit.replace("{handle}", creatorHandle)}
            </span>
          ) : null}
        </div>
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
      ) : (
        <iframe
          ref={iframeRef}
          src="/runtime/amfinder-player.html"
          title={presetData?.title || wr.title}
          allow="autoplay; fullscreen"
          style={{
            flex: 1,
            width: "100%",
            minHeight: 0,
            border: 0,
            background: "#0f0f10",
            display: "block",
          }}
        />
      )}
    </div>
  );
}
