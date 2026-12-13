"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FindResult } from "@/lib/types";
import { PresetList } from "@/components/ResultView";
import { useUi } from "@/components/LocaleProvider";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";
import { rememberHistoryLink, rememberHistoryResult } from "@/lib/history";
import { presetPathOf } from "@/lib/tiktok-link";
import { isTikTokUrlExpired } from "@/lib/video-util";

export type FeedItem = {
  url: string;
  handle?: string;
  snippet?: string;
  thumb?: string;
  thumbFallback?: string;
  avatar?: string;
  playUrl?: string;
  /** Dari daftar Jelajahi: jumlah & tipe preset sudah diketahui sebelum diambil. */
  presetCount?: number;
  presetType?: string;
};

type Lookup =
  | { state: "running" }
  | { state: "done"; result: FindResult }
  | { state: "error"; message: string };

type SheetState =
  | { kind: "list"; url: string; result: FindResult }
  | { kind: "empty"; url: string; commentsOff: boolean }
  | { kind: "error"; url: string; message: string };

/** Pilihan mute diingat selama sesi (sampai halaman dimuat ulang). */
let sessionMuted = true;

function BackIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.5 4.5 7 10l5.5 5.5" />
    </svg>
  );
}

function DownloadGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11" />
      <path d="m7 11 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}

function SpeakerGlyph({ muted }: { muted: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      {muted ? (
        <>
          <line x1="23" y1="9" x2="17" y2="15" />
          <line x1="17" y1="9" x2="23" y2="15" />
        </>
      ) : (
        <>
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        </>
      )}
    </svg>
  );
}

function Avatar({ src, handle }: { src?: string; handle: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span className="feed-avatar feed-avatar-fallback" aria-hidden="true">
        {(handle.replace(/^@/, "")[0] || "?").toUpperCase()}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="feed-avatar" src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function FeedVideo({
  item,
  active,
  muted,
  paused,
  startTime,
  onFail,
}: {
  item: FeedItem;
  active: boolean;
  muted: boolean;
  paused: boolean;
  /** Lanjutkan dari detik ini (preview grid yang sedang diputar). */
  startTime?: number;
  onFail: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const seeked = useRef(false);
  const src = item.playUrl;

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = muted;
  }, [muted]);

  // Elemen video yang dilepas dari DOM masih bisa terus bersuara: hentikan dan kosongkan sumbernya.
  useEffect(() => {
    const v = ref.current;
    return () => {
      if (!v) return;
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, []);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active && !paused) {
      const p = v.play();
      if (p) {
        p.catch(() => {
          // autoplay bersuara ditolak browser: ulangi dalam keadaan bisu
          v.muted = true;
          v.play().catch(() => undefined);
        });
      }
    } else {
      v.pause();
      if (!active) {
        try {
          v.currentTime = 0;
        } catch {
          /* belum siap */
        }
      }
    }
  }, [active, paused]);

  if (!src) return null;
  return (
    <video
      ref={ref}
      className="feed-video"
      src={src}
      poster={item.thumb || item.thumbFallback}
      playsInline
      disableRemotePlayback
      controls={false}
      loop
      muted={muted}
      preload={active ? "auto" : "metadata"}
      onLoadedMetadata={(e) => {
        if (!seeked.current && startTime && startTime > 0.3) {
          seeked.current = true;
          try {
            e.currentTarget.currentTime = startTime;
          } catch {
            /* belum bisa di-seek */
          }
        }
      }}
      onError={onFail}
    />
  );
}

export function PresetFeed({
  items,
  startIndex,
  startTime,
  onClose,
}: {
  items: FeedItem[];
  startIndex: number;
  startTime?: number;
  onClose: (lastIndex: number) => void;
}) {
  const ui = useUi();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const activeRef = useRef(startIndex);
  const [active, setActive] = useState(startIndex);
  const [muted, setMuted] = useState(sessionMuted);
  const [flash, setFlash] = useState(false);
  const flashTimer = useRef<number | null>(null);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [lookups, setLookups] = useState<Record<string, Lookup>>({});
  const lookupsRef = useRef<Record<string, Lookup>>({});
  const sourcesRef = useRef<Record<string, EventSource>>({});
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetDrag, setSheetDrag] = useState(0);
  const [sheetClosing, setSheetClosing] = useState(false);
  const sheetTimer = useRef<number | null>(null);
  const dragStartRef = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const closedRef = useRef(false);

  const total = items.length;

  // ----- kunci scroll body + sembunyikan bottom nav, kembalikan saat keluar -----
  useLayoutEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.dataset.feedOpen = "1";
    return () => {
      document.body.style.overflow = prevOverflow;
      delete document.body.dataset.feedOpen;
      window.scrollTo({ top: scrollY });
    };
  }, []);

  // ----- mulai dari video yang diketuk -----
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = startIndex * el.clientHeight;
    updateRail();
    el.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ----- tombol kembali bawaan HP menutup mode scroll -----
  useEffect(() => {
    window.history.pushState({ amfFeed: true }, "");
    const onPop = () => {
      if (!window.history.state?.amfFeed) finish();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const sources = sourcesRef.current;
    return () => {
      Object.values(sources).forEach((s) => s.close());
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      if (sheetTimer.current) window.clearTimeout(sheetTimer.current);
    };
  }, []);

  function finish() {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose(activeRef.current);
  }

  function requestClose() {
    if (window.history.state?.amfFeed) {
      window.history.back();
      return;
    }
    finish();
  }

  // ----- rail posisi: hanya transform, tanpa setState tiap frame -----
  const railFrame = useRef(0);
  function updateRail() {
    const el = scrollerRef.current;
    const marker = markerRef.current;
    if (!el || !marker || total < 2) return;
    const max = Math.max(1, (total - 1) * el.clientHeight);
    const p = Math.min(1, Math.max(0, el.scrollTop / max));
    const railH = 120;
    const markH = Math.max(14, railH / total);
    marker.style.height = `${markH}px`;
    marker.style.transform = `translate3d(0, ${(railH - markH) * p}px, 0)`;
  }
  function onScroll() {
    if (railFrame.current) return;
    railFrame.current = requestAnimationFrame(() => {
      railFrame.current = 0;
      updateRail();
    });
  }
  useEffect(
    () => () => {
      if (railFrame.current) cancelAnimationFrame(railFrame.current);
    },
    [],
  );

  // ----- hanya satu video aktif (IntersectionObserver) -----
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio >= 0.6) {
            const idx = Number((e.target as HTMLElement).dataset.index);
            if (!Number.isNaN(idx) && idx !== activeRef.current) {
              activeRef.current = idx;
              setActive(idx);
            }
          }
        }
      },
      { root, threshold: [0.6] },
    );
    root.querySelectorAll("[data-index]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [total]);

  // ----- mute lewat ketuk video -----
  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      sessionMuted = next;
      return next;
    });
    setFlash(true);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(false), 800);
  }, []);

  // ----- Ambil preset: alur /api/find yang sama dengan openVideo -----
  async function getPreset(item: FeedItem) {
    const url = item.url;
    const known = lookupsRef.current[url];
    if (known?.state === "running") return;
    if (known?.state === "done") {
      showResult(url, known.result);
      return;
    }
    const setLookup = (l: Lookup) => {
      lookupsRef.current = { ...lookupsRef.current, [url]: l };
      setLookups(lookupsRef.current);
    };
    setLookup({ state: "running" });
    rememberHistoryLink(url);
    const detailPath = presetPathOf(url);

    let token: string;
    try {
      token = await getSecurityToken();
    } catch {
      const message = ui.search.errSecurityShort;
      setLookup({ state: "error", message });
      setSheet({ kind: "error", url, message });
      return;
    }

    const source = new EventSource(withSecurityToken(`/api/find?url=${encodeURIComponent(url)}`, token));
    sourcesRef.current[url] = source;
    const fail = (message: string) => {
      source.close();
      delete sourcesRef.current[url];
      setLookup({ state: "error", message });
      setSheet({ kind: "error", url, message });
    };

    source.addEventListener("result", (event) => {
      try {
        const res = JSON.parse((event as MessageEvent).data) as FindResult;
        source.close();
        delete sourcesRef.current[url];
        rememberHistoryResult(url, res, detailPath);
        setLookup({ state: "done", result: res });
        showResult(url, res);
      } catch {
        fail(ui.search.errUnreadable);
      }
    });

    source.addEventListener("error", (event) => {
      const data = (event as MessageEvent).data;
      if (typeof data === "string" && data) {
        let msg: string = ui.search.errGeneric;
        try {
          msg = JSON.parse(data).message || msg;
        } catch {
          /* pakai pesan bawaan */
        }
        fail(msg);
        return;
      }
      if (source.readyState === EventSource.CLOSED) fail(ui.search.errConnection);
    });
  }

  function closeSheet() {
    if (!sheet || sheetClosing) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setSheet(null);
      setSheetDrag(0);
      return;
    }
    setSheetClosing(true);
    sheetTimer.current = window.setTimeout(() => {
      setSheet(null);
      setSheetClosing(false);
      setSheetDrag(0);
    }, 260);
  }

  function showResult(url: string, result: FindResult) {
    if (sheetTimer.current) window.clearTimeout(sheetTimer.current);
    setSheetClosing(false);
    setSheetDrag(0);
    if ((result.presetLinks?.length ?? 0) > 0) {
      setSheet({ kind: "list", url, result });
    } else {
      setSheet({ kind: "empty", url, commentsOff: result.checked?.commentsDisabled === true });
    }
  }

  // ----- bottom sheet: Escape, swipe turun -----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (sheet) closeSheet();
      else requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  useEffect(() => {
    if (sheet) sheetRef.current?.focus({ preventScroll: true });
  }, [sheet]);

  function onSheetPointerDown(e: React.PointerEvent) {
    dragStartRef.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onSheetPointerMove(e: React.PointerEvent) {
    if (dragStartRef.current === null) return;
    setSheetDrag(Math.max(0, e.clientY - dragStartRef.current));
  }
  function onSheetPointerUp() {
    if (dragStartRef.current === null) return;
    dragStartRef.current = null;
    if (sheetDrag > 90) closeSheet();
    else setSheetDrag(0);
  }

  const activeItem = items[active];
  const activeLookup = activeItem ? lookups[activeItem.url] : undefined;
  const sheetItem = sheet ? items.find((i) => i.url === sheet.url) : undefined;

  return (
    <div className="feed-root" data-theme="dark" role="region" aria-label={ui.search.resultsLabel}>
      <div
        ref={scrollerRef}
        className="feed-scroller"
        tabIndex={0}
        onScroll={onScroll}
        aria-hidden={sheet ? true : undefined}
      >
        {items.map((item, idx) => {
          const near = idx === active || idx === active + 1;
          const handle = item.handle || ui.search.videoFallback;
          const known = lookups[item.url];
          const count =
            known?.state === "done" ? (known.result.presetLinks?.length ?? 0) : (item.presetCount ?? 0);
          const hasXml =
            known?.state === "done"
              ? (known.result.presetLinks ?? []).some((p) => p.type === "xml")
              : item.presetType === "xml";
          const playable =
            Boolean(item.playUrl) && !isTikTokUrlExpired(item.playUrl) && !failed[item.url];
          const poster = item.thumb || item.thumbFallback;
          const busy = known?.state === "running";

          return (
            <section key={item.url} className="feed-page" data-index={idx}>
              <div
                className="feed-media"
                onClick={toggleMute}
                role="button"
                tabIndex={-1}
                aria-label={muted ? ui.search.unmuteVideo : ui.search.muteVideo}
              >
                {poster ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="feed-poster" src={poster} alt="" referrerPolicy="no-referrer" />
                ) : null}
                {near && playable ? (
                  <FeedVideo
                    item={item}
                    active={idx === active}
                    muted={muted}
                    paused={Boolean(sheet) && !sheetClosing}
                    startTime={idx === startIndex ? startTime : undefined}
                    onFail={() => setFailed((f) => ({ ...f, [item.url]: true }))}
                  />
                ) : null}
              </div>
              <div className="feed-scrim" aria-hidden="true" />

              <div className="feed-bottom">
                <div className="feed-meta">
                  <Avatar src={item.avatar} handle={handle} />
                  <span className="feed-handle">{handle}</span>
                  <span className="feed-chips">
                    {count > 0 ? <span className="feed-chip">{count}</span> : null}
                    {hasXml ? <span className="feed-chip">XML</span> : null}
                  </span>
                </div>
                <p className="feed-caption">{item.snippet || ui.search.noCaption}</p>
                <button
                  type="button"
                  className="feed-cta"
                  onClick={() => getPreset(item)}
                  disabled={busy}
                  aria-busy={busy || undefined}
                >
                  {busy ? <span className="feed-spinner" aria-hidden="true" /> : <DownloadGlyph />}
                  <span>{ui.search.getPreset}</span>
                </button>
              </div>
            </section>
          );
        })}
      </div>

      <button type="button" className="feed-back" aria-label={ui.search.backLabel} onClick={requestClose}>
        <BackIcon />
      </button>

      {total > 1 ? (
        <div className="feed-rail" aria-hidden="true">
          <span ref={markerRef} className="feed-rail-marker" />
        </div>
      ) : null}

      <div className={`feed-mute-flash${flash ? " is-on" : ""}`} aria-hidden="true">
        <SpeakerGlyph muted={muted} />
      </div>

      <div className="feed-live" aria-live="polite" role="status">
        {activeLookup?.state === "running" ? ui.buttons.searching : ""}
      </div>

      {sheet ? (
        <>
          <div
            className={`feed-sheet-scrim${sheetClosing ? " is-closing" : ""}`}
            onClick={closeSheet}
            aria-hidden="true"
          />
          <div
            ref={sheetRef}
            className="feed-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={ui.result.presetLinks}
            tabIndex={-1}
            style={
              sheetClosing
                ? { transform: "translate3d(0, 100%, 0)", transition: "transform 0.26s cubic-bezier(0.4, 0, 1, 1)" }
                : sheetDrag
                  ? { transform: `translate3d(0, ${sheetDrag}px, 0)`, transition: "none" }
                  : undefined
            }
          >
            <div
              className="feed-sheet-drag"
              onPointerDown={onSheetPointerDown}
              onPointerMove={onSheetPointerMove}
              onPointerUp={onSheetPointerUp}
              onPointerCancel={onSheetPointerUp}
            >
            <div className="feed-sheet-grab">
              <span className="feed-sheet-handle" aria-hidden="true" />
            </div>
            <div className="feed-sheet-head">
              <h2 className="feed-sheet-title">
                {ui.result.presetLinks}
                {sheet.kind === "list" ? (
                  <span className="badge badge-type section-count">{sheet.result.presetLinks?.length ?? 0}</span>
                ) : null}
              </h2>
              {sheetItem?.handle ? <span className="feed-sheet-handle-name">{sheetItem.handle}</span> : null}
            </div>
            </div>
            <div className="feed-sheet-body">
              {sheet.kind === "list" ? (
                <PresetList presets={sheet.result.presetLinks ?? []} />
              ) : sheet.kind === "empty" ? (
                <div className="feed-sheet-note">
                  <strong>{sheet.commentsOff ? ui.search.commentsOffTag : ui.search.missModalTitle}</strong>
                  <p>{sheet.commentsOff ? ui.states.commentsDisabled : ui.search.missModalText}</p>
                </div>
              ) : (
                <div className="feed-sheet-note" role="alert">
                  <p>{sheet.message || ui.search.errGeneric}</p>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
