"use client";

import { attachPresetLoop } from "@/lib/preset-loop";
import { movePlayingVideo } from "@/lib/move-playing-video";
import { startBgDebug } from "@/lib/bgAudioDebug";
import { isBgAudioOn, isNativeAppEnv, setBgAudio, mirrorOwnsSound, stopMirror, syncBgAudioToNative, syncVideoToMirror, tickMirror } from "@/lib/bgAudio";
import { isNativeSplashBlocking, onNativeSplashGone } from "@/lib/native-splash";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FindResult } from "@/lib/types";
import { PresetList } from "@/components/ResultView";
import { useLocale, useUi } from "@/components/LocaleProvider";
import BrandScan from "@/components/BrandScan";
import { format } from "@/lib/i18n";
import { FeedSeekbar } from "@/components/FeedSeekbar";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";
import { readHistoryEntries, rememberHistoryLink, rememberHistoryResult, setHistorySaved } from "@/lib/history";
import { presetPathOf } from "@/lib/tiktok-link";
import { extractTikTokId, isTikTokUrlExpired, tiktokUploadTime } from "@/lib/video-util";
import { downloadMedia, type MediaKind } from "@/lib/media-download";

export type FeedItem = {
  videoId?: string;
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
  | { state: "running"; startedAt: number }
  | { state: "done"; result: FindResult }
  | { state: "error"; message: string };

type SheetState =
  | { kind: "list"; url: string; result: FindResult }
  | { kind: "empty"; url: string; commentsOff: boolean }
  | { kind: "error"; url: string; message: string };

/** Video 9:16 memenuhi layar; selain itu tampil utuh di tengah dengan latar blur (seperti TikTok). */
const COVER_MAX_RATIO = 0.62;

export type FeedCloseInfo = {
  /** Detik pemutaran video yang sedang aktif saat feed ditutup. */
  time: number;
  /** true jika video preview grid yang dibawa masuk masih yang aktif (sudah dikembalikan ke grid, tetap jalan). */
  adoptedActive: boolean;
};

export function BackIcon() {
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

function PlayGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" />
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
  index,
  preload,
  register,
  onMeta,
  onReady,
  onFail,
}: {
  item: FeedItem;
  index: number;
  preload: "auto" | "metadata" | "none";
  register: (index: number, el: HTMLVideoElement, attached: boolean) => void;
  onMeta: (url: string, w: number, h: number) => void;
  onReady?: () => void;
  onFail: () => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  const setVideoRef = useCallback((el: HTMLVideoElement | null) => {
    const previous = ref.current;
    if (previous) {
      register(index, previous, false);
      queueMicrotask(() => {
        if (previous.isConnected) return;
        previous.removeAttribute("src");
        previous.load();
      });
    }
    ref.current = el;
    if (el) register(index, el, true);
  }, [index, register]);

  useEffect(() => {
    const video = ref.current;
    if (video) return attachPresetLoop(video, item.url);
  }, [item.url, item.playUrl]);

  if (!item.playUrl) return null;
  return (
    <video
      ref={setVideoRef}
      className="feed-video"
      src={item.playUrl}
      poster={item.thumb || item.thumbFallback}
      playsInline
      disableRemotePlayback
      controls={false}
      loop
      preload={preload}
      onLoadedMetadata={(e) => {
        onMeta(item.url, e.currentTarget.videoWidth, e.currentTarget.videoHeight);
        onReady?.();
      }}
      onLoadedData={onReady}
      onCanPlay={onReady}
      onError={onFail}
    />
  );
}

const SHEET_CLOSE_MS = 260;

/**
 * Bottom sheet link preset. Drag dan animasi tutup dikerjakan langsung lewat DOM
 * (transform), jadi feed di belakangnya tidak di-render ulang selama gerakan.
 */
/** Gerak sheet (drag, tutup beranimasi, Escape) dikerjakan lewat DOM langsung; dipakai sheet preset dan sheet menu. */
function useSheetMotion(onClosed: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const dragRef = useRef<{ startY: number; lastY: number; lastT: number; vy: number; dy: number } | null>(null);
  const frameRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const close = useCallback(() => {
    const panel = panelRef.current;
    const scrim = scrimRef.current;
    if (closingRef.current || !panel) return;
    closingRef.current = true;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      onClosed();
      return;
    }
    panel.style.transition = `transform ${SHEET_CLOSE_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`;
    panel.style.transform = "translate3d(0, 100%, 0)";
    if (scrim) {
      scrim.style.transition = `opacity ${SHEET_CLOSE_MS}ms ease`;
      scrim.style.opacity = "0";
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onClosed();
    };
    panel.addEventListener("transitionend", finish, { once: true });
    timerRef.current = window.setTimeout(finish, SHEET_CLOSE_MS + 80);
  }, [onClosed]);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [close]);

  function onPointerDown(e: React.PointerEvent) {
    if (closingRef.current) return;
    dragRef.current = { startY: e.clientY, lastY: e.clientY, lastT: e.timeStamp, vy: 0, dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const panel = panelRef.current;
    if (panel) panel.style.transition = "none";
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    const panel = panelRef.current;
    if (!d || !panel) return;
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.vy = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    d.dy = Math.max(0, e.clientY - d.startY);
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const cur = dragRef.current;
      if (!cur || !panelRef.current) return;
      panelRef.current.style.transform = `translate3d(0, ${cur.dy}px, 0)`;
      if (scrimRef.current) {
        const h = panelRef.current.offsetHeight || 1;
        scrimRef.current.style.opacity = String(Math.max(0, 1 - cur.dy / h));
      }
    });
  }

  function onPointerUp() {
    const d = dragRef.current;
    const panel = panelRef.current;
    dragRef.current = null;
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    if (!d || !panel) return;
    if (d.dy > 90 || d.vy > 0.6) {
      close();
      return;
    }
    // kembali ke posisi semula dengan halus
    panel.style.transition = "transform 0.22s cubic-bezier(0.32, 0.72, 0, 1)";
    panel.style.transform = "translate3d(0, 0, 0)";
    if (scrimRef.current) {
      scrimRef.current.style.transition = "opacity 0.22s ease";
      scrimRef.current.style.opacity = "1";
    }
  }

  return {
    panelRef,
    scrimRef,
    close,
    drag: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}

const PresetSheet = memo(function PresetSheet({
  sheet,
  handle,
  onClosed,
}: {
  sheet: SheetState;
  handle?: string;
  onClosed: () => void;
}) {
  const ui = useUi();
  const { panelRef, scrimRef, close, drag } = useSheetMotion(onClosed);

  return (
    <>
      <div ref={scrimRef} className="feed-sheet-scrim" onClick={close} aria-hidden="true" />
      <div
        ref={panelRef}
        className="feed-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={ui.result.presetLinks}
        tabIndex={-1}
      >
        <div
          className="feed-sheet-drag"
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          onPointerCancel={drag.onPointerCancel}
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
            {handle ? <span className="feed-sheet-handle-name">{handle}</span> : null}
          </div>
        </div>
        <div className="feed-sheet-body">
          {sheet.kind === "list" ? (
            <PresetList
              presets={sheet.result.presetLinks ?? []}
              creatorHandle={
                (sheet.result.authorDetail?.uniqueId
                  ? `@${sheet.result.authorDetail.uniqueId}`
                  : sheet.result.author) || undefined
              }
              fallbackAudioUrl={sheet.result.video?.music?.playUrl || sheet.result.video?.playUrl || undefined}
            />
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
  );
});

function Ico({ children, size = 24 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Ikon headphone (SVG vektor, tajam di semua ukuran) untuk baris Audio Latar Belakang. */
function HeadphoneIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
      <rect x="3" y="14" width="4" height="6.5" rx="1.6" />
      <rect x="17" y="14" width="4" height="6.5" rx="1.6" />
    </svg>
  );
}

/** Ikon peringatan (segitiga) untuk catatan "hanya di aplikasi". */
function WarnNoteIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4.5" />
      <path d="M12 17.5h.01" />
    </svg>
  );
}

/** Ikon speaker dicoret untuk baris Matikan suara. */
function SpeakerOffIcon() {
  return (
    <Ico size={22}>
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <path d="m22 9-6 6M16 9l6 6" />
    </Ico>
  );
}

// Ikon bookmark (Khushmeen Sidhu, domain publik, svgrepo.com/svg/410000). Tersimpan: bagian dalamnya terisi.
const BOOKMARK_OUTER = "M56.0783 107.382C55.4041 108.47 54.645 109.505 53.8083 110.474C41.3062 122.797 28.7751 135.09 16.2149 147.353C14.0892 149.468 11.7634 151.374 9.27033 153.043C5.04205 155.798 1.705 154.135 1.00105 149.114C0.880203 147.788 0.852448 146.455 0.917897 145.124C0.964697 113.828 0.930928 82.5317 1.11293 51.2362C1.18378 38.9257 1.66869 26.6152 2.12109 14.3105C2.32537 11.6584 2.7779 9.03129 3.47299 6.46332C4.21009 3.25696 5.09796 2.39559 8.47798 2.1245C15.3478 1.57324 22.2313 0.939644 29.1155 0.846904C54.251 0.510311 79.3897 0.402671 104.527 0.150391C107.856 0.184034 111.148 0.847844 114.229 2.10645C114.975 2.3557 115.635 2.81229 116.13 3.42268C116.625 4.03307 116.935 4.77187 117.024 5.55211C117.262 7.08419 117.366 8.63381 117.335 10.1839C115.675 53.3361 114.86 96.4946 116.072 139.676C116.054 143.084 115.767 146.486 115.213 149.848C114.88 152.368 112.483 153.852 109.719 153.48C106.933 153.093 104.387 151.697 102.565 149.56C88.7036 134.096 71.7678 122.033 56.0783 107.382Z";
const BOOKMARK_INNER = "M108.629 7.75387L10.4976 8.46337C10.3676 9.60868 10.2481 10.2502 10.2331 10.8935C10.083 17.6564 9.79098 24.4206 9.83713 31.1822C10.0789 66.5829 10.3705 101.983 10.712 137.382C10.7185 138.076 10.8115 138.769 10.8999 139.936C12.092 138.828 12.9111 138.112 13.6788 137.347C25.9464 125.103 38.2079 112.855 50.4634 100.602C54.9348 96.123 57.7733 96.0063 62.4611 100.122C68.3898 105.326 74.414 110.423 80.3179 115.656C88.7133 123.096 97.0353 130.619 105.398 138.096C105.947 138.504 106.521 138.878 107.115 139.218C104.65 95.2053 107.356 51.7531 108.629 7.75387Z";

function BookmarkIcon({ filled }: { filled?: boolean }) {
  return (
    <svg width="24" height="24" viewBox="-48 -29 213 213" fill="none" aria-hidden="true">
      <path d={BOOKMARK_OUTER + BOOKMARK_INNER} fill="currentColor" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
      {filled ? <path d={BOOKMARK_INNER} fill="currentColor" /> : null}
    </svg>
  );
}

function DotsGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

/** Link video yang bisa dibuka/dibagikan: URL penuh apa adanya, ID angka dijadikan link tonton. */
function videoLink(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const id = extractTikTokId(url) || (/^\d{8,}$/.test(url) ? url : null);
  return id ? `https://www.tiktok.com/@/video/${id}` : `https://${url.replace(/^\/+/, "")}`;
}

type DlState = { kind: MediaKind; status: "busy" | "ok" | "error"; message?: string };

const MenuSheet = memo(function MenuSheet({
  item,
  soundOff,
  saved,
  onClosed,
  onToggleSound,
  onToggleSave,
  onDownload,
}: {
  item: FeedItem;
  soundOff: boolean;
  saved: boolean;
  onClosed: () => void;
  onToggleSound: () => void;
  onToggleSave: () => void;
  onDownload: (kind: MediaKind) => Promise<{ ok: boolean; message?: string }>;
}) {
  const ui = useUi();
  const { panelRef, scrimRef, close, drag } = useSheetMotion(onClosed);
  const [copied, setCopied] = useState(false);
  const [dl, setDl] = useState<DlState | null>(null);
  const timerRef = useRef<number | null>(null);
  const link = videoLink(item.url);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const itemVideoId = (item.videoId || extractTikTokId(item.url) || "").trim();
  const shareUrl = /^\d{15,20}$/.test(itemVideoId)
    ? `https://amfinder.web.id/explore/${itemVideoId}`
    : link;

  async function copyText(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  async function onCopy() {
    if (await copyText(shareUrl)) {
      setCopied(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    }
  }

  async function onShare() {
    const nativeBridge = (
      window as unknown as {
        AMFinderNative?: { shareExploreLink?: (url: string) => boolean };
      }
    ).AMFinderNative;
    if (
      /^\d{15,20}$/.test(itemVideoId) &&
      nativeBridge &&
      typeof nativeBridge.shareExploreLink === "function"
    ) {
      try {
        if (nativeBridge.shareExploreLink(shareUrl)) return;
      } catch {
        // Bridge gagal: lanjut ke fallback share browser / salin link.
      }
    }
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ url: shareUrl });
        return;
      } catch (err) {
        if ((err as { name?: string } | null)?.name === "AbortError") return;
      }
    }
    await onCopy();
  }

  function onOpen() {
    const bridge = (window as unknown as { AMFinderNative?: { openContent?: (u: string, p: string, id: string) => void } }).AMFinderNative;
    if (bridge && typeof bridge.openContent === "function") {
      bridge.openContent(link, "tiktok", extractTikTokId(link) || "");
      return;
    }
    window.open(link, "_blank", "noopener");
  }

  async function startDownload(kind: MediaKind) {
    if (dl?.status === "busy") return;
    setDl({ kind, status: "busy" });
    const res = await onDownload(kind);
    setDl(res.ok ? { kind, status: "ok" } : { kind, status: "error", message: res.message });
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setDl(null), 3200);
  }

  const dlBusy = dl?.status === "busy";
  const dlTile = (kind: MediaKind, label: string, icon: React.ReactNode) => {
    const mine = dl?.kind === kind ? dl : null;
    const state = mine?.status;
    return {
      key: kind,
      label: state === "busy" ? (kind === "video" ? ui.result.downloadingVideo : ui.result.downloadingAudio) : state === "ok" ? ui.result.downloadSuccess : label,
      icon:
        state === "busy" ? (
          <span className="feed-spinner feed-menu-spinner" aria-hidden="true" />
        ) : state === "ok" ? (
          <Ico><path d="m5 12.5 4.5 4.5L19 7.5" /></Ico>
        ) : (
          icon
        ),
      run: () => void startDownload(kind),
      disabled: dlBusy && state !== "busy",
      busy: state === "busy",
      hot: state === "ok",
    };
  };

  const tiles: { key: string; label: string; icon: React.ReactNode; run: () => void; disabled?: boolean; busy?: boolean; hot?: boolean }[] = [
    dlTile("video", ui.search.menuDownloadVideo, <Ico><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></Ico>),
    dlTile("audio", ui.search.menuDownloadSong, <Ico><path d="M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></Ico>),
    { key: "save", label: saved ? ui.search.menuSaved : ui.search.menuSave, icon: <BookmarkIcon filled={saved} />, run: onToggleSave, hot: saved },
    { key: "share", label: copied ? ui.buttons.copied : ui.search.menuShare, icon: <Ico><path d="M12 16V4m0 0-4 4m4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" /></Ico>, run: () => void onShare() },
  ];

  const [bgAudio, setBgAudioState] = useState<boolean>(() => isBgAudioOn());
  const bgAudioSupported = isNativeAppEnv();
  function toggleBgAudio() {
    if (!bgAudioSupported) return;
    const next = !bgAudio;
    setBgAudio(next);
    setBgAudioState(next);
  }

  const rows: { key: string; title: string; sub: string; icon: React.ReactNode; lead?: React.ReactNode; run: () => void; toggle?: boolean; disabled?: boolean; warn?: boolean }[] = [
    { key: "open", title: ui.search.menuOpenTikTok, sub: ui.search.menuOpenTikTokDesc, icon: <Ico size={22}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Ico>, run: onOpen },
    {
      key: "sound",
      title: ui.result.mute,
      sub: ui.search.menuMuteDesc,
      icon: null,
      lead: <SpeakerOffIcon />,
      toggle: soundOff,
      run: onToggleSound,
    },
    {
      key: "bgaudio",
      title: ui.search.menuBgAudio,
      sub: bgAudioSupported ? ui.search.menuBgAudioDesc : ui.search.menuBgAudioWebWarn,
      icon: null,
      lead: <HeadphoneIcon />,
      toggle: bgAudioSupported ? bgAudio : false,
      disabled: !bgAudioSupported,
      warn: !bgAudioSupported,
      run: toggleBgAudio,
    },
  ];

  return (
    <>
      <div ref={scrimRef} className="feed-sheet-scrim" onClick={close} aria-hidden="true" />
      <div ref={panelRef} className="feed-sheet feed-menu" role="dialog" aria-modal="true" aria-label={ui.search.menuTitle} tabIndex={-1}>
        <div
          className="feed-sheet-drag"
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          onPointerCancel={drag.onPointerCancel}
        >
          <div className="feed-sheet-grab">
            <span className="feed-sheet-handle" aria-hidden="true" />
          </div>
        </div>
        <div className="feed-menu-body">
          <div className="feed-menu-tiles">
            {tiles.map((t) => (
              <button
                key={t.key}
                type="button"
                className={t.hot ? "feed-menu-tile is-done" : "feed-menu-tile"}
                onClick={t.run}
                disabled={t.disabled}
                aria-busy={t.busy || undefined}
              >
                <span className="feed-menu-tile-icon">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>
          {dl?.status === "error" ? (
            <p className="feed-menu-status" role="alert">
              {dl.message || ui.search.errGeneric}
            </p>
          ) : null}
          <div className="feed-menu-list">
            {rows.map((r) => (
              <button
                key={r.key}
                type="button"
                className="feed-menu-row"
                onClick={r.run}
                disabled={r.disabled}
                role={r.toggle === undefined ? undefined : "switch"}
                aria-checked={r.toggle === undefined ? undefined : r.toggle}
              >
                {r.lead ? <span className="feed-menu-row-lead">{r.lead}</span> : null}
                <span className="feed-menu-row-text">
                  <span className="feed-menu-row-title">{r.title}</span>
                  {r.warn ? (
                    <span className="feed-menu-row-notewrap">
                      <span className="feed-menu-row-note">
                        <WarnNoteIcon />
                        {r.sub}
                      </span>
                    </span>
                  ) : (
                    <span className="feed-menu-row-sub">{r.sub}</span>
                  )}
                </span>
                {r.toggle === undefined ? (
                  <span className="feed-menu-row-icon">{r.icon}</span>
                ) : (
                  <span className="feed-menu-switch" data-on={r.toggle ? "1" : undefined} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
});

function ExpandableCaption({ text }: { text: string }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const caption = textRef.current;
    if (!caption) return;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(caption).lineHeight);
      const overflows = caption.scrollHeight > 2 * lineHeight + 1;
      setOverflowing(overflows);
      if (!overflows) setExpanded(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(caption);
    return () => observer.disconnect();
  }, [text]);

  return (
    <button
      type="button"
      className={`feed-caption-toggle${expanded ? " is-expanded" : ""}`}
      disabled={!overflowing}
      aria-expanded={overflowing ? expanded : undefined}
      onClick={() => setExpanded((open) => !open)}
    >
      <span ref={textRef} className="feed-caption">{text}</span>
    </button>
  );
}

function formatUploadAge(timestamp: number, now: number, formatter: Intl.RelativeTimeFormat) {
  const minutes = Math.floor((now - timestamp) / 60_000);
  const days = Math.floor(minutes / 1440);
  if (days >= 365) return formatter.format(-Math.floor(days / 365), "year");
  if (days >= 30) return formatter.format(-Math.min(11, Math.floor(days / 30)), "month");
  if (days >= 7) return formatter.format(-Math.floor(days / 7), "week");
  if (days >= 1) return formatter.format(-days, "day");
  if (minutes >= 60) return formatter.format(-Math.floor(minutes / 60), "hour");
  return formatter.format(-minutes, "minute");
}

export function PresetFeed({
  items,
  startIndex,
  adopt,
  onClose,
  onNeedMore,
  loadingMore,
  onActiveItemChange,
  onVideoFail,
}: {
  items: FeedItem[];
  startIndex: number;
  /** Video preview grid yang sedang berjalan: dipindah utuh ke feed supaya tidak putus sedetik pun. */
  adopt?: HTMLVideoElement | null;
  onClose: (lastIndex: number, info: FeedCloseInfo) => void;
  /** Dipanggil saat sisa item di depan <= 3 (feed tak berujung, mis. Jelajah). */
  onNeedMore?: () => void;
  /** true saat halaman berikutnya sedang diambil. */
  loadingMore?: boolean;
  /** Dipanggil hanya saat item aktif berubah (untuk sinkronisasi URL replaceState di Jelajah). */
  onActiveItemChange?: (item: FeedItem, index: number) => void;
  /** Dipanggil saat pemutaran video gagal (mis. CDN kedaluwarsa). */
  onVideoFail?: (item: FeedItem) => void;
}) {
  const ui = useUi();
  const { locale } = useLocale();
  const relativeTime = useMemo(() => new Intl.RelativeTimeFormat(locale), [locale]);
  const absoluteDate = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "long" }), [locale]);
  const now = Date.now();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const activeRef = useRef(startIndex);
  const [active, setActive] = useState(startIndex);
  const [userPaused, setUserPaused] = useState(false);
  const [adoptFailed, setAdoptFailed] = useState(false);
  const [soundOff, setSoundOff] = useState(false);
  const soundOffRef = useRef(false);
  const autoMutedRef = useRef(false);
  // Deep link dari APK: tahan video Jelajah sampai splash native benar-benar hilang,
  // lalu tunggu frame pertama siap supaya gambar dan suara mulai bersamaan.
  const [initialSplashBlocked] = useState(() => isNativeSplashBlocking());
  const splashBlockedRef = useRef(initialSplashBlocked);
  const firstFrameGateRef = useRef(initialSplashBlocked);
  const scrubbingRef = useRef(false);
  const [savedUrls, setSavedUrls] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    for (const entry of readHistoryEntries()) if (entry.saved) out[entry.url] = true;
    return out;
  });
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const elsRef = useRef<Record<number, HTMLVideoElement>>({});
  const adoptHostRef = useRef<HTMLDivElement | null>(null);
  const adoptedRef = useRef<{
    el: HTMLVideoElement;
    parent: Node;
    next: Node | null;
    muted: boolean;
    className: string;
  } | null>(null);
  const pausedRef = useRef(false);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [lookups, setLookups] = useState<Record<string, Lookup>>({});
  const lookupsRef = useRef<Record<string, Lookup>>({});
  const sourcesRef = useRef<Record<string, EventSource>>({});
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [menuUrl, setMenuUrl] = useState<string | null>(null);
  const closedRef = useRef(false);

  const total = items.length;
  const activeSrc = items[active]?.playUrl;

  // Hormati mode hemat data: jangan preload video berikutnya.
  const [saveData, setSaveData] = useState(false);
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    setSaveData(conn?.saveData === true);
  }, []);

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

  // ----- bawa video preview grid ke feed (dipindah di DOM secara sinkron, tidak berhenti) -----
  useLayoutEffect(() => {
    const host = adoptHostRef.current;
    if (!adopt) return undefined;
    if (!host || !adopt.isConnected || !adopt.parentNode) {
      setAdoptFailed(true);
      return undefined;
    }
    adoptedRef.current = {
      el: adopt,
      parent: adopt.parentNode,
      next: adopt.nextSibling,
      muted: adopt.muted,
      className: adopt.className,
    };
    movePlayingVideo(adopt, host);
    adopt.classList.add("feed-video");
    adopt.muted = false;
    adopt.controls = false;
    elsRef.current[startIndex] = adopt;
    applyPlaybackRef.current();
    if (adopt.videoWidth > 0 && adopt.videoHeight > 0) {
      const ratio = adopt.videoWidth / adopt.videoHeight;
      setRatios((r) => ({ ...r, [items[startIndex].url]: ratio }));
    }
    return () => releaseAdopted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Kembalikan video preview ke tempat asalnya di grid (dipanggil sebelum state grid berubah). */
  function releaseAdopted(keepPlaying = false) {
    const a = adoptedRef.current;
    if (!a) return;
    adoptedRef.current = null;
    stopMirror(a.el, true);
    delete elsRef.current[startIndex];
    a.el.classList.remove("feed-video");
    a.el.className = a.className;
    const next = a.next && a.next.parentNode === a.parent ? a.next : null;
    movePlayingVideo(a.el, a.parent, next);
    a.el.muted = a.muted;
    if (keepPlaying) {
      if (a.el.paused) a.el.play().catch(() => undefined);
    } else {
      a.el.pause();
    }
  }

  // Pause the previous player before starting the newly active one.
  function applyPlayback() {
    if (closedRef.current) return;
    const activeEl = elsRef.current[activeRef.current];
    for (const el of Object.values(elsRef.current)) {
      if (el === activeEl) continue;
      if (!el.paused) el.pause();
      if (el.currentTime > 0) el.currentTime = 0;
    }
    if (!activeEl) return;
    if (soundOffRef.current) activeEl.muted = true;
    if (splashBlockedRef.current) {
      if (!activeEl.paused) activeEl.pause();
      return;
    }
    if (firstFrameGateRef.current) {
      // Tunggu sampai frame pertama video tujuan benar-benar terdekode.
      if (activeEl.readyState < 2 || activeEl.videoWidth <= 0) {
        if (!activeEl.paused) activeEl.pause();
        return;
      }
      if (pausedRef.current || scrubbingRef.current || document.hidden) {
        if (!activeEl.paused) activeEl.pause();
        return;
      }
      firstFrameGateRef.current = false;
    }
    if (pausedRef.current || scrubbingRef.current || document.hidden) {
      if (!activeEl.paused) activeEl.pause();
      return;
    }
    if (!activeEl.paused) return;
    activeEl.play().catch((err: unknown) => {
      if ((err as { name?: string } | null)?.name !== "NotAllowedError") return;
      if (
        closedRef.current || document.hidden || pausedRef.current || scrubbingRef.current ||
        elsRef.current[activeRef.current] !== activeEl
      ) return;
      autoMutedRef.current = true;
      activeEl.muted = true;
      activeEl.play().catch(() => undefined);
    });
  }

  function guardPlay(target: EventTarget) {
    if (!(target instanceof HTMLVideoElement)) return;
    if (
      target !== elsRef.current[activeRef.current] ||
      pausedRef.current ||
      scrubbingRef.current ||
      splashBlockedRef.current ||
      firstFrameGateRef.current
    ) target.pause();
  }
  const registerEl = useCallback((index: number, el: HTMLVideoElement, attached: boolean) => {
    if (!attached) {
      if (elsRef.current[index] === el) delete elsRef.current[index];
      el.pause();
      return;
    }
    elsRef.current[index] = el;
    applyPlaybackRef.current();
  }, []);
  const applyPlaybackRef = useRef(applyPlayback);
  applyPlaybackRef.current = applyPlayback;
  pausedRef.current = userPaused;
  useEffect(() => {
    const syncSplashGate = () => {
      const blocked = isNativeSplashBlocking();
      splashBlockedRef.current = blocked;
      if (!blocked) applyPlaybackRef.current();
    };
    const off = onNativeSplashGone(syncSplashGate);
    syncSplashGate();
    return off;
  }, []);
  useEffect(() => {
    applyPlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const video = elsRef.current[activeRef.current];
    tickMirror(video, !userPaused && !soundOffRef.current && !autoMutedRef.current, soundOffRef.current || autoMutedRef.current);
  }, [active, activeSrc, userPaused, adoptFailed]);

  useEffect(() => {
    if (!closedRef.current && items[active]) {
      onActiveItemChange?.(items[active], active);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // ----- tab tersembunyi: jeda; balik lagi: lanjut (kecuali user menjeda) -----
  useEffect(() => {
    syncBgAudioToNative();
    startBgDebug();
    const activeVideo = () => elsRef.current[activeRef.current];
    const tick = () => {
      const v = activeVideo();
      // Chromium menjeda <video> sendiri saat tab/app disembunyikan; begitu terlihat lagi, lanjutkan.
      if (isBgAudioOn() && !document.hidden && v && v.paused && !pausedRef.current && !scrubbingRef.current && v.readyState >= 2) {
        applyPlaybackRef.current();
      }
      tickMirror(v, !pausedRef.current && !scrubbingRef.current && !soundOffRef.current && !autoMutedRef.current, soundOffRef.current || autoMutedRef.current);
    };
    const onVis = () => {
      if (document.hidden) {
        // Switch menyala: audio pendamping sudah berbunyi, biarkan. Mati: jeda seperti biasa.
        if (!isBgAudioOn()) activeVideo()?.pause();
      } else {
        syncVideoToMirror(activeVideo());
        applyPlaybackRef.current();
        tick();
      }
    };
    tick();
    const tickTimer = window.setInterval(tick, 400);
    window.addEventListener("am-bg-audio-change", tick);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("am-bg-audio-change", tick);
      window.clearInterval(tickTimer);
      stopMirror(activeVideo(), soundOffRef.current);
      Object.values(elsRef.current).forEach((v) => {
        if (v && v !== adoptedRef.current?.el && !v.paused) v.pause();
      });
    };
  }, []);

  // Jika autoplay awal dibisukan browser (mis. buka /explore langsung dari WhatsApp),
  // sentuhan/geseran/tombol pertama di mana saja langsung menyalakan suara tanpa tulisan tambahan.
  useEffect(() => {
    const unlockSound = () => {
      if (!autoMutedRef.current || soundOffRef.current) return;
      const el = elsRef.current[activeRef.current];
      if (!el || mirrorOwnsSound(el)) return;
      autoMutedRef.current = false;
      el.muted = false;
    };
    window.addEventListener("pointerdown", unlockSound, { passive: true });
    window.addEventListener("touchend", unlockSound, { passive: true });
    window.addEventListener("keydown", unlockSound);
    return () => {
      window.removeEventListener("pointerdown", unlockSound);
      window.removeEventListener("touchend", unlockSound);
      window.removeEventListener("keydown", unlockSound);
    };
  }, []);

  const onMeta = useCallback((url: string, w: number, h: number) => {
    if (w > 0 && h > 0) setRatios((r) => (r[url] === w / h ? r : { ...r, [url]: w / h }));
  }, []);
  /** Perkiraan awal dari gambar sampul, supaya tata letak tidak lompat saat metadata video datang. */
  const onPosterLoad = useCallback((url: string, w: number, h: number) => {
    if (w > 0 && h > 0) setRatios((r) => (r[url] !== undefined ? r : { ...r, [url]: w / h }));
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
    };
  }, []);

  useEffect(() => {
    const keepUrl = items[active]?.url;
    const stale = Object.entries(lookupsRef.current).filter(
      ([url, l]) => l.state === "running" && url !== keepUrl,
    );
    if (stale.length === 0) return;
    const next = { ...lookupsRef.current };
    for (const [url] of stale) {
      sourcesRef.current[url]?.close();
      delete sourcesRef.current[url];
      delete next[url];
    }
    lookupsRef.current = next;
    setLookups(next);
  }, [active, items]);

  function finish() {
    if (closedRef.current) return;
    closedRef.current = true;
    const last = activeRef.current;
    const adoptedActive = Boolean(adoptedRef.current) && last === startIndex;
    const activeEl = elsRef.current[last];
    const time = activeEl?.currentTime ?? 0;
    stopMirror(activeEl, true);
    for (const video of Object.values(elsRef.current)) {
      if (video !== adoptedRef.current?.el || !adoptedActive) video.pause();
    }
    releaseAdopted(adoptedActive);
    onClose(last, { time, adoptedActive });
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
              setUserPaused(false);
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

  // ----- minta halaman berikutnya saat sisa item di depan tinggal <= 3 -----
  useEffect(() => {
    if (!onNeedMore || loadingMore) return;
    if (total > 0 && active >= total - 3) onNeedMore();
  }, [active, total, loadingMore, onNeedMore]);

  const [saveToast, setSaveToast] = useState<{ id: number; saved: boolean; lift: number } | null>(null);
  const saveToastTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(saveToastTimer.current), []);

  const savedRef = useRef(savedUrls);
  savedRef.current = savedUrls;
  const toggleSave = useCallback(
    (url: string) => {
      const target = items.find((i) => i.url === url);
      const next = !savedRef.current[url];
      setHistorySaved(
        {
          url,
          title: target?.snippet,
          author: target?.handle,
          thumb: target?.thumb,
          presetCount: target?.presetCount,
        },
        next,
      );
      setSavedUrls((prev) => ({ ...prev, [url]: next }));
      window.clearTimeout(saveToastTimer.current);
      const panel = document.querySelector<HTMLElement>(".feed-menu");
      const lift = panel ? Math.round(panel.getBoundingClientRect().height) + 14 : 0;
      setSaveToast({ id: Date.now(), saved: next, lift });
      saveToastTimer.current = window.setTimeout(() => setSaveToast(null), 2400);
    },
    [items],
  );

  // ----- Matikan / nyalakan suara dari menu meatball, berlaku untuk semua video di feed -----
  const toggleSound = useCallback(() => {
    const next = !soundOffRef.current;
    soundOffRef.current = next;
    setSoundOff(next);
    if (next) stopMirror(elsRef.current[activeRef.current], true);
    autoMutedRef.current = false;
    Object.values(elsRef.current).forEach((el) => {
      el.muted = next;
    });
  }, []);

  // ----- seekbar: video aktif + serah-terima play/pause saat scrubbing -----
  const getActiveVideo = useCallback(() => elsRef.current[activeRef.current] ?? null, []);
  const onScrubChange = useCallback((scrubbing: boolean) => {
    scrubbingRef.current = scrubbing;
    // saat dilepas, putar lagi hanya jika user tidak sedang menjeda manual
    if (!scrubbing) applyPlaybackRef.current();
  }, []);

  // ----- ketuk video: putar / jeda -----
  const togglePlay = useCallback(() => {
    const el = elsRef.current[activeRef.current];
    if (el?.muted && autoMutedRef.current && !soundOffRef.current && !mirrorOwnsSound(el)) {
      // autoplay sempat dibisukan browser: ketukan pertama membunyikan
      autoMutedRef.current = false;
      el.muted = false;
      if (!el.paused) return;
    }
    setUserPaused((p) => !p);
  }, []);

  // ----- Ambil preset: alur /api/find yang sama dengan openVideo -----
  async function getPreset(item: FeedItem, silent = false) {
    const url = item.url;
    const known = lookupsRef.current[url];
    if (known?.state === "running") return;
    if (known?.state === "done") {
      if (!silent) showResult(url, known.result);
      return;
    }
    const setLookup = (l: Lookup) => {
      lookupsRef.current = { ...lookupsRef.current, [url]: l };
      setLookups(lookupsRef.current);
    };
    setLookup({ state: "running", startedAt: Date.now() });
    rememberHistoryLink(url);
    const detailPath = presetPathOf(url);

    let token: string;
    try {
      token = await getSecurityToken();
    } catch {
      if (lookupsRef.current[url]?.state !== "running") return;
      const message = ui.search.errSecurityShort;
      setLookup({ state: "error", message });
      if (!silent) setSheet({ kind: "error", url, message });
      return;
    }

    if (lookupsRef.current[url]?.state !== "running") return;

    const source = new EventSource(withSecurityToken(`/api/find?url=${encodeURIComponent(url)}`, token));
    sourcesRef.current[url] = source;
    const fail = (message: string) => {
      source.close();
      delete sourcesRef.current[url];
      setLookup({ state: "error", message });
      if (!silent) setSheet({ kind: "error", url, message });
    };

    source.addEventListener("result", (event) => {
      try {
        const res = JSON.parse((event as MessageEvent).data) as FindResult;
        source.close();
        delete sourcesRef.current[url];
        rememberHistoryResult(url, res, detailPath);
        setLookup({ state: "done", result: res });
        if (!silent) showResult(url, res);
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

  /** Hasil pencarian untuk unduhan: pakai yang sudah ada, atau jalankan pencarian tanpa membuka sheet. */
  async function ensureResult(item: FeedItem): Promise<FindResult | null> {
    const url = item.url;
    const known = lookupsRef.current[url];
    if (known?.state === "done") return known.result;
    if (!known || known.state === "error") void getPreset(item, true);
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline && !closedRef.current) {
      await new Promise((r) => setTimeout(r, 250));
      const cur = lookupsRef.current[url];
      if (cur?.state === "done") return cur.result;
      if (!cur || cur.state === "error") return null;
    }
    return null;
  }

  async function menuDownload(item: FeedItem, kind: MediaKind): Promise<{ ok: boolean; message?: string }> {
    const res = await ensureResult(item);
    const id = res?.videoId ? String(res.videoId) : "";
    if (!res || !id) return { ok: false, message: ui.search.errGeneric };
    const v = res.video;
    const title =
      kind === "audio"
        ? v?.music?.title || v?.title || item.snippet || ""
        : v?.description || v?.title || item.snippet || "";
    return downloadMedia(kind, id, title, ui);
  }

  function showResult(url: string, result: FindResult) {
    if ((result.presetLinks?.length ?? 0) > 0) {
      setSheet({ kind: "list", url, result });
    } else {
      setSheet({ kind: "empty", url, commentsOff: result.checked?.commentsDisabled === true });
    }
  }

  // Escape menutup feed (saat sheet terbuka, Escape ditangani sheet sendiri)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sheet && !menuUrl) requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, menuUrl]);

  const activeItem = items[active];
  const activeLookup = activeItem ? lookups[activeItem.url] : undefined;
  const sheetItem = sheet ? items.find((i) => i.url === sheet.url) : undefined;
  const menuItem = menuUrl ? items.find((i) => i.url === menuUrl) : undefined;

  return (
    <div className="feed-root" data-theme="dark" role="region" aria-label={ui.search.resultsLabel}>
      <div
        ref={scrollerRef}
        className="feed-scroller"
        tabIndex={0}
        onScroll={onScroll}
        onPlayCapture={(e) => guardPlay(e.target)}
        aria-hidden={sheet ? true : undefined}
      >
        {items.map((item, idx) => {
          const near = Math.abs(idx - active) <= 1;
          const handle = item.handle || ui.search.videoFallback;
          const uploadedAt = tiktokUploadTime(item.videoId || extractTikTokId(item.url), now);
          const known = lookups[item.url];
          const count =
            known?.state === "done" ? (known.result.presetLinks?.length ?? 0) : (item.presetCount ?? 0);
          const hasXml =
            known?.state === "done"
              ? (known.result.presetLinks ?? []).some((p) => p.type === "xml")
              : item.presetType === "xml";
          const failKey = item.playUrl || item.url;
          const playable =
            Boolean(item.playUrl) && !isTikTokUrlExpired(item.playUrl) && !failed[failKey];
          const poster = item.thumb || item.thumbFallback;
          const adopted = idx === startIndex && adopt && !adoptFailed;
          const busy = known?.state === "running";
          const ratio = ratios[item.url];
          const contain = ratio !== undefined && ratio >= COVER_MAX_RATIO;

          return (
            <section key={item.url} className="feed-page" data-index={idx}>
              <div
                className={`feed-media${contain ? " is-contain" : ""}`}
                onClick={togglePlay}
                role="button"
                tabIndex={-1}
                aria-label={idx === active && userPaused ? ui.search.playVideo : ui.search.pauseVideo}
              >
                {poster ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    className="feed-bgblur"
                    src={poster}
                    alt=""
                    referrerPolicy="no-referrer"
                    onLoad={(e) => onPosterLoad(item.url, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
                  />
                ) : null}
                <div className="feed-stage" ref={adopted ? adoptHostRef : undefined}>
                  {poster && !(near && playable) && !adopted ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="feed-poster" src={poster} alt="" referrerPolicy="no-referrer" />
                  ) : null}
                  {near && playable && !adopted ? (
                    <FeedVideo
                      item={item}
                      index={idx}
                      preload={
                        saveData
                          ? idx === active
                            ? "auto"
                            : "none"
                          : idx >= active && idx <= active + 1
                            ? "auto"
                            : "metadata"
                      }
                      register={registerEl}
                      onMeta={onMeta}
                      onReady={applyPlayback}
                      onFail={() => {
                        setFailed((f) => ({ ...f, [failKey]: true }));
                        onVideoFail?.(item);
                      }}
                    />
                  ) : null}
                </div>
                {idx === active && userPaused ? (
                  <span className="feed-play-indicator" aria-hidden="true">
                    <PlayGlyph />
                  </span>
                ) : null}
              </div>
              <div className="feed-scrim" aria-hidden="true" />

              <div className="feed-bottom">
                <div className="feed-meta">
                  <Avatar src={item.avatar} handle={handle} />
                  <div className="feed-byline">
                    <span className="feed-handle">{handle}</span>
                    {uploadedAt !== null ? (
                      <time className="feed-upload-age" dateTime={new Date(uploadedAt).toISOString()} title={absoluteDate.format(uploadedAt)}>
                        {formatUploadAge(uploadedAt, now, relativeTime)}
                      </time>
                    ) : null}
                  </div>
                  <span className="feed-chips">
                    {count > 0 ? <span className="feed-chip">{count}</span> : null}
                    {hasXml ? <span className="feed-chip">XML</span> : null}
                  </span>
                  <button type="button" className="feed-more" aria-label={ui.search.menuMore} aria-haspopup="dialog" onClick={() => setMenuUrl(item.url)}>
                    <DotsGlyph />
                  </button>
                </div>
                {idx === active && item.snippet ? (
                  <ExpandableCaption key={item.snippet} text={item.snippet} />
                ) : (
                  <p className="feed-caption">{item.snippet || ui.search.noCaption}</p>
                )}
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

      <FeedSeekbar getVideo={getActiveVideo} onScrubChange={onScrubChange} label={ui.result.seek} />

      {loadingMore ? (
        <div className="feed-loading-pill" aria-hidden="true">
          <span className="feed-spinner" />
        </div>
      ) : null}

      {activeLookup?.state === "running" ? (
        <div className="feed-scan-pill">
          <BrandScan compact title={ui.scan.presets} startTime={activeLookup.startedAt} />
        </div>
      ) : null}

      {menuItem ? (
        <MenuSheet
          key={menuItem.url}
          item={menuItem}
          soundOff={soundOff}
          saved={!!savedUrls[menuItem.url]}
          onClosed={() => setMenuUrl(null)}
          onToggleSound={toggleSound}
          onToggleSave={() => toggleSave(menuItem.url)}
          onDownload={(kind) => menuDownload(menuItem, kind)}
        />
      ) : null}

      {sheet ? <PresetSheet sheet={sheet} handle={sheetItem?.handle} onClosed={() => setSheet(null)} /> : null}

      {saveToast ? (
        <div
          className="feed-toast"
          role="status"
          aria-live="polite"
          key={saveToast.id}
          style={saveToast.lift ? ({ "--feed-toast-bottom": `${saveToast.lift}px` } as React.CSSProperties) : undefined}
        >
          <svg className={saveToast.saved ? "feed-toast-check" : "feed-toast-check is-removed"} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle className="feed-toast-ring" cx="12" cy="12" r="10" />
            <path className="feed-toast-tick" d={saveToast.saved ? "m7.5 12.5 3 3 6-6.5" : "m8 8 8 8m0-8-8 8"} />
          </svg>
          <span>
            {format(saveToast.saved ? ui.search.saveToast : ui.search.unsaveToast, {
              place: ui.history.title,
            })}
          </span>
        </div>
      ) : null}
    </div>
  );
}
