"use client";

import { extractVideoUrl, isVideoLink, shortCodeOf, videoIdOf } from "@/lib/tiktok-link";
import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { FindResult } from "@/lib/types";
import { useUi } from "@/components/LocaleProvider";
import { ResultView } from "@/components/ResultView";
import { FoundToast } from "@/components/FoundToast";
import { HowSteps } from "@/components/HowSteps";
import BrandScan from "./BrandScan";
import SearchTest from "./SearchTest";
import { SEARCH_STARTED_EVENT } from "@/lib/promo-events";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";
import {
  HISTORY_CHIP_LIMIT,
  readHistoryEntries,
  rememberHistoryLink,
  rememberHistoryResult,
  type HistoryEntry,
} from "@/lib/history";

type Phase = "idle" | "running" | "done" | "error";

type Battery = { level: number; charging: boolean };

async function readBattery(): Promise<Battery | null> {
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (typeof nav.getBattery !== "function") return null;
  try {
    const status = await nav.getBattery();
    return { level: Math.round(status.level * 100), charging: status.charging };
  } catch {
    return null;
  }
}

// Kolom link disimpan di sini supaya masih terisi waktu tombol Kembali dari
// alamat detail (/preset/...) atau waktu pindah tab — komponennya memang ikut
// di-unmount, jadi state React-nya hilang.
const DRAFT_KEY = "amfinder:draft";

type Mode = "url" | "search";

function UrlIcon() {
  return (
    <svg className="mode-tab-icon" viewBox="0 0 48 48" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform="scale(2)">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" className="ic-fg" strokeWidth="1.9" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" className="ic-ac" strokeWidth="1.9" />
      </g>
    </svg>
  );
}

function SearchPresetIcon() {
  return (
    <svg className="mode-tab-icon" viewBox="0 0 48 48" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="20.5" cy="20.5" r="13.5" className="ic-fg" strokeWidth="3.3" />
      <path d="M30.1 30.1 43 43" className="ic-fg" strokeWidth="3.9" />
      <g transform="translate(20.5 20.5) scale(0.62) translate(-24 -24)">
        <g transform="translate(24 24) scale(0.8) translate(-24 -25.7)" className="ic-ac" strokeWidth="3.8">
          <path d="M43.5,28.3294a19.5,19.5,0,0,0-39,0" />
          <path d="M18.4694,32.593a6.9229,6.9229,0,0,0,9.79-9.7905" />
          <path d="M23.25,39.1706a11.2273,11.2273,0,1,0,0-22.4545" />
          <path d="M34.6024,38.2223a14.6374,14.6374,0,1,0-20.7-20.7" />
        </g>
      </g>
    </svg>
  );
}

export function Finder({
  initialMode,
  initialQuery,
  initialUrl,
}: {
  initialMode?: Mode;
  initialQuery?: string;
  /** Link video yang langsung ditempel ke kolom URL waktu komponen ke-mount. */
  initialUrl?: string;
} = {}) {
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<FindResult | null>(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const ui = useUi();
  const [mode, setMode] = useState<Mode>(initialMode ?? "url");
  const tabsRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({
    active: false,
    dragging: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    baseX: 0,
    minX: 0,
    maxX: 0,
    w0: 0,
    w1: 0,
    currentX: 0,
    currentW: 0,
    targetX: 0,
    targetW: 0,
    vx: 0,
    vw: 0,
    lastClientX: 0,
    lastTime: 0,
    lastFrameTime: 0,
    sx: 1,
    sy: 1,
    skew: 0,
    sheenX: 0,
    sheenY: 0,
    rafId: 0,
    springing: false,
    suppressClick: false,
  });

  const applyGlassVars = (
    el: HTMLDivElement,
    x: number,
    w: number,
    sx: number,
    sy: number,
    skew: number,
    sheenX: number,
    sheenY: number,
  ) => {
    el.style.setProperty("--seg-x", `${x.toFixed(2)}px`);
    el.style.setProperty("--seg-w", `${w.toFixed(2)}px`);
    el.style.setProperty("--seg-sx", sx.toFixed(4));
    el.style.setProperty("--seg-sy", sy.toFixed(4));
    el.style.setProperty("--seg-skew", `${skew.toFixed(2)}deg`);
    el.style.setProperty("--seg-sheen-x", `${sheenX.toFixed(2)}px`);
    el.style.setProperty("--seg-sheen-y", `${sheenY.toFixed(2)}px`);
  };

  useLayoutEffect(() => {
    const el = tabsRef.current;
    if (!el) return undefined;
    const place = () => {
      if (dragRef.current.dragging || dragRef.current.springing) return;
      const active = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!active) return;
      applyGlassVars(el, active.offsetLeft, active.offsetWidth, 1, 1, 0, 0, 0);
      el.dataset.ready = "1";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    if (document.fonts) document.fonts.ready.then(place);
    return () => {
      observer.disconnect();
    };
  }, [mode, ui.finder.tabUrl, ui.finder.tabSearch]);

  const winCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const d = dragRef.current;
    return () => {
      winCleanupRef.current?.();
      winCleanupRef.current = null;
      if (d.rafId) {
        cancelAnimationFrame(d.rafId);
        d.rafId = 0;
      }
    };
  }, []);

  const startGlassLoop = () => {
    const d = dragRef.current;
    if (d.rafId) return;
    d.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const el = tabsRef.current;
      if (!el) {
        d.rafId = 0;
        return;
      }
      const dt = Math.min(2.5, Math.max(0.4, (now - d.lastFrameTime) / 16.667));
      d.lastFrameTime = now;
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

      if (d.dragging) {
        const follow = 1 - Math.pow(1 - 0.52, dt);
        const prevX = d.currentX;
        d.currentX += (d.targetX - d.currentX) * follow;
        d.currentW += (d.targetW - d.currentW) * follow;
        const moveVel = (d.currentX - prevX) / dt;
        const speed = Math.abs(d.vx * 0.55 + moveVel * 0.45);
        const targetSx = reduced ? 1 : 1.015 + Math.min(0.065, speed * 0.0024);
        const targetSy = reduced ? 1 : 1.012 - Math.min(0.032, speed * 0.0012);
        const targetSkew = reduced
          ? 0
          : Math.max(-3.2, Math.min(3.2, -d.vx * 0.09));
        const span = Math.max(1, d.maxX - d.minX);
        const progress = Math.max(0, Math.min(1, (d.currentX - d.minX) / span));
        const targetSheenX = (progress - 0.5) * 26 + Math.max(-18, Math.min(18, d.vx * 0.7));
        const targetSheenY = Math.min(4, speed * 0.14);

        const shapeEase = 1 - Math.pow(1 - 0.32, dt);
        d.sx += (targetSx - d.sx) * shapeEase;
        d.sy += (targetSy - d.sy) * shapeEase;
        d.skew += (targetSkew - d.skew) * shapeEase;
        d.sheenX += (targetSheenX - d.sheenX) * shapeEase;
        d.sheenY += (targetSheenY - d.sheenY) * shapeEase;
        d.vx *= Math.pow(0.86, dt);

        applyGlassVars(el, d.currentX, d.currentW, d.sx, d.sy, d.skew, d.sheenX, d.sheenY);
        d.rafId = requestAnimationFrame(tick);
        return;
      }

      if (d.springing) {
        if (reduced) {
          applyGlassVars(el, d.targetX, d.targetW, 1, 1, 0, 0, 0);
          d.springing = false;
          d.rafId = 0;
          delete el.dataset.dragging;
          return;
        }
        const stiffness = 0.19;
        const damping = 0.72;
        const forceX = (d.targetX - d.currentX) * stiffness;
        const forceW = (d.targetW - d.currentW) * stiffness;
        d.vx = (d.vx + forceX * dt) * Math.pow(damping, dt);
        d.vw = (d.vw + forceW * dt) * Math.pow(damping, dt);
        d.currentX += d.vx * dt;
        d.currentW += d.vw * dt;

        const settleEase = 1 - Math.pow(1 - 0.24, dt);
        const velStretch = Math.min(0.035, Math.abs(d.vx) * 0.002);
        d.sx += (1 + velStretch - d.sx) * settleEase;
        d.sy += (1 - velStretch * 0.5 - d.sy) * settleEase;
        d.skew += (Math.max(-2, Math.min(2, -d.vx * 0.08)) - d.skew) * settleEase;
        d.sheenX += (0 - d.sheenX) * settleEase;
        d.sheenY += (0 - d.sheenY) * settleEase;

        applyGlassVars(el, d.currentX, d.currentW, d.sx, d.sy, d.skew, d.sheenX, d.sheenY);

        const done =
          Math.abs(d.targetX - d.currentX) < 0.15 &&
          Math.abs(d.targetW - d.currentW) < 0.15 &&
          Math.abs(d.vx) < 0.06 &&
          Math.abs(d.sx - 1) < 0.002 &&
          Math.abs(d.skew) < 0.05;

        if (done) {
          applyGlassVars(el, d.targetX, d.targetW, 1, 1, 0, 0, 0);
          d.springing = false;
          d.rafId = 0;
          delete el.dataset.dragging;
          return;
        }
        d.rafId = requestAnimationFrame(tick);
        return;
      }

      d.rafId = 0;
    };
    d.rafId = requestAnimationFrame(tick);
  };

  const handleTabsPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = tabsRef.current;
    if (!el) return;
    const tab0 = el.querySelector<HTMLElement>("#tab-url");
    const tab1 = el.querySelector<HTMLElement>("#tab-search");
    const active = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!tab0 || !tab1 || !active) return;

    winCleanupRef.current?.();
    winCleanupRef.current = null;

    const d = dragRef.current;
    const wasSpringing = d.springing;
    if (d.rafId) {
      cancelAnimationFrame(d.rafId);
      d.rafId = 0;
    }
    d.active = true;
    d.dragging = false;
    d.springing = false;
    d.suppressClick = false;
    d.pointerId = e.pointerId;
    d.startX = e.clientX;
    d.startY = e.clientY;
    d.lastClientX = e.clientX;
    d.lastTime = performance.now();
    d.minX = tab0.offsetLeft;
    d.maxX = tab1.offsetLeft;
    d.w0 = tab0.offsetWidth;
    d.w1 = tab1.offsetWidth;
    d.baseX = wasSpringing ? d.currentX : active.offsetLeft;
    d.currentX = d.baseX;
    d.currentW = wasSpringing ? d.currentW : active.offsetWidth;
    d.targetX = d.baseX;
    d.targetW = d.currentW;
    d.vx = 0;
    d.vw = 0;
    el.dataset.ready = "1";
    el.dataset.pressed = "1";

    const onWinMove = (ev: PointerEvent) => {
      if (!d.active || ev.pointerId !== d.pointerId) return;
      const dx = ev.clientX - d.startX;
      const dy = ev.clientY - d.startY;

      if (!d.dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          d.active = false;
          delete el.dataset.pressed;
          winCleanupRef.current?.();
          winCleanupRef.current = null;
          return;
        }
        if (Math.abs(dx) < 6) return;
        d.dragging = true;
        d.suppressClick = true;
        el.dataset.dragging = "1";
      }

      const now = performance.now();
      const dtMs = Math.max(8, now - d.lastTime);
      const instVx = ((ev.clientX - d.lastClientX) / dtMs) * 16.667;
      d.vx = d.vx * 0.55 + instVx * 0.45;
      d.lastClientX = ev.clientX;
      d.lastTime = now;

      const rawX = d.baseX + dx;
      const rubber = (over: number) => (over * 16) / (over + 28);
      let clampedX = rawX;
      if (rawX < d.minX) clampedX = d.minX - rubber(d.minX - rawX);
      else if (rawX > d.maxX) clampedX = d.maxX + rubber(rawX - d.maxX);

      const span = Math.max(1, d.maxX - d.minX);
      const progress = Math.max(0, Math.min(1, (clampedX - d.minX) / span));
      d.targetX = clampedX;
      d.targetW = d.w0 + (d.w1 - d.w0) * progress;

      startGlassLoop();
    };

    const onWinEnd = (ev: PointerEvent) => {
      if (!d.active || ev.pointerId !== d.pointerId) return;
      d.active = false;
      delete el.dataset.pressed;
      winCleanupRef.current?.();
      winCleanupRef.current = null;

      if (!d.dragging) return;
      d.dragging = false;

      const span = Math.max(1, d.maxX - d.minX);
      const progress = Math.max(0, Math.min(1, (d.currentX - d.minX) / span));
      const flickVx = performance.now() - d.lastTime < 90 ? d.vx : 0;
      let targetMode: Mode;
      if (flickVx > 2.2) targetMode = "search";
      else if (flickVx < -2.2) targetMode = "url";
      else targetMode = progress >= 0.5 ? "search" : "url";

      const targetTab = targetMode === "url" ? tab0 : tab1;
      d.targetX = targetTab.offsetLeft;
      d.targetW = targetTab.offsetWidth;
      d.springing = true;
      startGlassLoop();

      const currentMode = el.dataset.mode === "search" ? "search" : "url";
      if (targetMode !== currentMode) {
        chooseMode(targetMode);
      }

      window.setTimeout(() => {
        dragRef.current.suppressClick = false;
      }, 120);
    };

    window.addEventListener("pointermove", onWinMove, { passive: true });
    window.addEventListener("pointerup", onWinEnd);
    window.addEventListener("pointercancel", onWinEnd);
    winCleanupRef.current = () => {
      window.removeEventListener("pointermove", onWinMove);
      window.removeEventListener("pointerup", onWinEnd);
      window.removeEventListener("pointercancel", onWinEnd);
    };
  };

  const handleTabsClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.suppressClick) {
      dragRef.current.suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const [scanStartTime, setScanStartTime] = useState<number | null>(null);
  const pathname = usePathname();
  const [searchDetailOpen, setSearchDetailOpen] = useState(false);
  const sourceRef = useRef<EventSource | null>(null);
  const detailRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const finishedRef = useRef(false);
  const runRef = useRef(0);
  const batteryRef = useRef<Battery | null>(null);
  // Kata kunci terkini dari tab Cari Preset, dipakai buat menjaga ?q= di alamat.
  const searchQueryRef = useRef("");

  useEffect(() => {
    // App Android nyuntik objek `AndroidClipboard` ke halaman (buat tombol paste).
    // Deteksi itu jalan di SEMUA versi APK yang sudah beredar, jadi monitor bisa
    // membedakan "lewat aplikasi" tanpa perlu rilis aplikasi baru. Tandanya disimpan
    // di cookie, otomatis ikut di tiap permintaan berikutnya.
    try {
      if (typeof window !== "undefined" && "AndroidClipboard" in window) {
        document.cookie = "am_app=1; path=/; max-age=31536000; samesite=lax";
      }
    } catch {
      /* cookie bukan kebutuhan utama */
    }

    setHistory(readHistoryEntries().slice(0, HISTORY_CHIP_LIMIT));
    let cancelled = false;
    void readBattery().then(battery => {
      if (cancelled) return;
      batteryRef.current = battery;
      try {
        void fetch("/api/v1/event", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: location.pathname, battery }),
        });
      } catch {
        /* log visit bukan kebutuhan utama */
      }
    });
    return () => {
      cancelled = true;
      sourceRef.current?.close();
    };
  }, []);

  function remember(link: string) {
    // Sumber kebenarannya localStorage, bukan state React. Efek mount di
    // halaman preset bisa memanggil search() di tick yang sama waktu riwayat
    // belum sempat masuk state — state-nya masih [], dan riwayat lama ikut
    // tertimpa kalau cuma mengandalkan state.
    setHistory(rememberHistoryLink(link).slice(0, HISTORY_CHIP_LIMIT));
  }

  async function search(link: string) {
    const rawTarget = link.trim();
    if (!rawTarget) return;

    const target = extractVideoUrl(rawTarget);
    if (!target) {
      sourceRef.current?.close();
      finishedRef.current = true;
      setPhase("error");
      setError(ui.finder.errNotVideo);
      return;
    }

    const runId = ++runRef.current;

    sourceRef.current?.close();
    finishedRef.current = false;
    remember(target);
    setValue(target);
    try {
      localStorage.setItem(DRAFT_KEY, target);
    } catch {
      /* draft bukan kebutuhan utama */
    }
    window.dispatchEvent(new Event(SEARCH_STARTED_EVENT));
    setPhase("running");
    setScanStartTime(Date.now());
    setResult(null);
    setError("");

    let token: string;
    try {
      token = await getSecurityToken();
    } catch {
      if (runId !== runRef.current) return;
      setPhase("error");
      setError(ui.finder.errSecurity);
      return;
    }
    if (runId !== runRef.current) return;

    const battery = batteryRef.current;
    const batteryQuery = battery
      ? `&bat=${battery.level}&chg=${battery.charging ? 1 : 0}`
      : "";
    const source = new EventSource(
      withSecurityToken(`/api/find?url=${encodeURIComponent(target)}${batteryQuery}`, token)
    );
    sourceRef.current = source;

    source.addEventListener("result", (event) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      source.close();
      try {
        const data = JSON.parse((event as MessageEvent).data) as FindResult;
        if (data.ok === false) {
          setPhase("error");
          setScanStartTime(null);
          setError(data.error || ui.finder.errScraper);
          return;
        }
        setResult(data);
        setPhase("done");
        setScanStartTime(null);
        const detailPath = openDetailAddress(target, data);
        setHistory(
          rememberHistoryResult(target, data, detailPath).slice(0, HISTORY_CHIP_LIMIT),
        );
      } catch {
        setPhase("error");
        setError(ui.finder.errUnreadable);
      }
    });

    source.addEventListener("error", (event) => {
      if (finishedRef.current) return;
      const data = (event as MessageEvent).data;
      if (typeof data === "string" && data) {
        finishedRef.current = true;
        source.close();
        setPhase("error");
        try {
          setError(JSON.parse(data).message || ui.finder.errGeneric);
        } catch {
          setError(ui.finder.errGeneric);
        }
        return;
      }
      if (source.readyState === EventSource.CLOSED) {
        finishedRef.current = true;
        setPhase("error");
        setError(ui.finder.errClosed);
      }
    });
  }

  useEffect(() => {
    try {
      const draft = localStorage.getItem(DRAFT_KEY);
      if (draft) setValue(draft);
    } catch {
      // storage diblokir — kolom link dibiarkan kosong
    }
  }, []);

  // /preset/<sumber>/<id> nempel Finder di sini supaya tampilannya sama persis
  // dengan beranda, cuma kolom linknya sudah terisi dan pengecekan langsung
  // jalan — jadi tautan yang dibagikan langsung menampilkan hasil.
  // Penanda amfDetail dipasang di awal; tanpa itu, efek pathname di bawah akan
  // menganggap kita baru keluar dari halaman detail lalu menghapus hasilnya.
  useEffect(() => {
    if (!initialUrl) return;
    detailRef.current = true;
    try {
      window.history.replaceState({ ...(window.history.state || {}), amfDetail: true }, "");
    } catch {
      /* history bisa diblokir — pencarian tetap jalan */
    }
    setValue(initialUrl);
    search(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Panel yang tidak aktif cuma disembunyikan, jadi video di dalamnya harus
  // dihentikan manual. Listener "play" (fase capture) juga menahan autoplay
  // yang baru jalan saat hasil datang ketika panelnya sedang tersembunyi.
  useEffect(() => {
    const panel = document.getElementById(mode === "url" ? "panel-search" : "panel-url");
    if (!panel) return;
    const stop = (event: Event) => {
      if (event.target instanceof HTMLVideoElement) event.target.pause();
    };
    panel.querySelectorAll("video").forEach((video) => video.pause());
    panel.addEventListener("play", stop, true);
    return () => panel.removeEventListener("play", stop, true);
  }, [mode]);

  function chooseMode(next: Mode) {
    if (mode === next) return;
    setMode(next);
    // Alamat ikut tab (/ buat URL Video, /search buat Cari Preset). Pakai
    // pushState biasa, bukan router, supaya komponen tetap hidup dan panel yang
    // satunya nggak ke-reset. Next tetap sinkron sendiri lewat ACTION_RESTORE.
    // Kata kunci terakhir dibawa ke alamat supaya pindah tab bolak-balik tidak
    // menghilangkan ?q= dari tautan /search.
    const query = searchQueryRef.current.trim();
    const path =
      next === "search" ? (query ? `/search?q=${encodeURIComponent(query)}` : "/search") : "/";
    const current = window.location.pathname + window.location.search;
    if (current !== path) window.history.pushState({}, "", path);
  }

  // Keluar dari /preset/<sumber>/<id> lewat tombol Kembali/Maju: tutup panel
  // hasil. Kolom link sengaja dibiarkan — itu memang yang diminta.
  // Sengaja CUMA dipasang di listener popstate. Ganti tab (URL Video ↔ Cari
  // Preset) juga mendorong alamat baru, tapi itu bukan berarti keluar dari
  // halaman detail — orang sering bolak-balik sambil mau lihat hasil yang sama.
  const closeDetail = () => {
    if (!detailRef.current || window.history.state?.amfDetail) return;
    detailRef.current = false;
    setPhase("idle");
    setResult(null);
    setError("");
  };

  // Tab mengikuti alamat. Panel hasil sengaja tidak ditutup di sini — lihat
  // catatan di closeDetail.
  useEffect(() => {
    if (pathname === "/search") setMode("search");
    else if (pathname === "/") setMode("url");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    const onPop = closeDetail;
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Alamat berubah ke /preset/<sumber>/<id> begitu pengecekan selesai, jadi
  // satu video selalu punya satu alamat yang bisa dibagiin. Nggak dipanggil
  // lewat router — biar panel hasilnya tidak hilang.
  function openDetailAddress(target: string, data: FindResult): string | null {
    // Video tanpa preset tidak perlu dibuatkan alamat detail. Hasilnya tetap
    // tampil di halaman pencarian, tapi jangan sampai kartu "Tidak ketemu"
    // membuka /preset/... yang isinya cuma detail video.
    if (!data.found && (data.presetLinks?.length ?? 0) === 0) return null;

    const short = shortCodeOf(target);
    const fromInput = videoIdOf(target);
    const source =
      fromInput?.source ??
      (/youtube|youtu\.be/i.test(data.videoUrl ?? "") ? "youtube" : "tiktok");
    const id = fromInput?.id ?? (typeof data.videoId === "string" ? data.videoId : null);
    if (!id) return null;
    // Link pendek (vt.tiktok.com/xxx) dipertahankan bentuk pendeknya di alamat —
    // jauh lebih enak dilihat daripada ID numerik panjang. Halaman preset memang
    // menerima kode pendek, jadi tautannya tetap bisa dibuka lagi.
    const next =
      short && source === "tiktok"
        ? `/preset/tiktok/${short}`
        : `/preset/${source}/${id}`;
    // Sudah berdiri di alamat yang benar (misalnya halaman preset yang ke-mount
    // dengan link ini): jangan tambah entri riwayat yang isinya sama.
    if (window.location.pathname === next) return next;
    try {
      localStorage.setItem(DRAFT_KEY, target);
    } catch {
      /* draft bukan kebutuhan utama */
    }
    window.history.pushState({ amfDetail: true }, "", next);
    detailRef.current = true;
    return next;
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (phase === "running") return;
    // Pencarian baru sambil masih berada di halaman detail: lepas penandanya
    // dulu supaya alamat bisa berganti ke video berikutnya. URL-nya sendiri
    // menyusul diganti openDetailAddress begitu hasilnya datang.
    detailRef.current = false;
    try {
      window.history.replaceState({}, "", window.location.pathname);
    } catch {
      /* history bisa diblokir — abaikan */
    }
    search(value);
  }

  function clearInput() {
    setValue("");
    // Draft ikut dihapus — kalau tidak, link yang sama balik lagi lewat efek
    // mount waktu halaman di-refresh.
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* draft bukan kebutuhan utama */
    }
    // Kosongkan kolom berarti selesai dengan video ini. Kalau sedang berdiri
    // di halaman preset, alamatnya langsung diganti ke beranda dan hasilnya
    // dibuang — tidak ada lagi yang dicari, jadi tidak ada gunanya tetap
    // menempel di /preset/<sumber>/<id>. Pakai replaceState supaya entri
    // halaman preset ikut terhapus dari riwayat, bukan menumpuk di belakang.
    if (window.location.pathname.startsWith("/preset/")) {
      detailRef.current = false;
      setPhase("idle");
      setResult(null);
      setError("");
      try {
        window.history.replaceState({}, "", "/");
      } catch {
        /* history bisa diblokir — abaikan */
      }
    }
    inputRef.current?.focus();
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setValue(text.trim());
        return;
      }
    } catch {
      // WebView (APK) nolak clipboard-read permission — fallback ke bridge native
    }
    try {
      const bridge = (window as { AndroidClipboard?: { read?: () => string } })
        .AndroidClipboard;
      const text = bridge?.read?.();
      if (text) {
        setValue(text.trim());
        return;
      }
    } catch {
      // bridge gak ada (buka via browser biasa)
    }
    inputRef.current?.focus();
  }

  return (
    <>
      <svg className="mode-tab-svg-defs" aria-hidden="true" focusable="false">
        <defs>
          <filter id="mode-tab-liquid-glass" x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.018 0.042"
              numOctaves="2"
              seed="7"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="10"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>
      <div
        ref={tabsRef}
        className="mode-tabs"
        data-mode={mode}
        role="tablist"
        aria-label={ui.finder.tabsLabel}
        onPointerDown={handleTabsPointerDown}
        onClickCapture={handleTabsClickCapture}
      >
        <span className="mode-tabs-backdrop" aria-hidden="true" />
        <span className="mode-tab-glass" aria-hidden="true">
          <span className="mode-tab-glass-refract" />
          <span className="mode-tab-glass-sheen" />
          <span className="mode-tab-glass-rim" />
        </span>
        <button
          type="button"
          role="tab"
          id="tab-url"
          aria-selected={mode === "url"}
          aria-controls="panel-url"
          className="mode-tab"
          onClick={() => chooseMode("url")}
        >
          <UrlIcon />
          {ui.finder.tabUrl}
        </button>
        <button
          type="button"
          role="tab"
          id="tab-search"
          aria-selected={mode === "search"}
          aria-controls="panel-search"
          className="mode-tab"
          onClick={() => chooseMode("search")}
        >
          <SearchPresetIcon />
          {ui.finder.tabSearch}
        </button>
      </div>

      {mode === "url" ? (
        <p className="page-sub" data-nosnippet>
          {ui.finder.subUrl}
        </p>
      ) : !searchDetailOpen ? (
        <p className="page-sub" data-nosnippet>
          {ui.finder.subSearch}
        </p>
      ) : null}

      <div id="panel-search" role="tabpanel" aria-labelledby="tab-search" hidden={mode !== "search"}>
        <SearchTest
          embedded
          initialQuery={initialQuery}
          onTikTokLink={(link) => {
            setValue(link);
            chooseMode("url");
          }}
          onDetailChange={setSearchDetailOpen}
          onQueryChange={(next) => {
            searchQueryRef.current = next;
          }}
        />
      </div>

      <div id="panel-url" role="tabpanel" aria-labelledby="tab-url" hidden={mode !== "url"}>
      <div className="search-wrap">
        <form className="search-form" role="search" onSubmit={onSubmit}>
          <label className="sr-only" htmlFor="tt">
            {ui.finder.linkLabel}
          </label>
          <span className="search-field">
            <span className="search-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.6-3.6" />
              </svg>
            </span>
            <input
              id="tt"
              ref={inputRef}
              className="search-input"
              type="url"
              name="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder={ui.finder.placeholder}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <span className="search-actions">
              {value ? (
                <button
                  type="button"
                  className="clear-btn"
                  aria-label={ui.finder.clearLink}
                  onClick={clearInput}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </button>
              ) : (
                <button
                  type="button"
                  className="clear-btn"
                  aria-label={ui.buttons.paste}
                  title={ui.buttons.paste}
                  onClick={pasteFromClipboard}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="8" y="2" width="8" height="4" rx="1" />
                    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                  </svg>
                </button>
              )}
            </span>
          </span>
          <button className="btn-primary" type="submit" disabled={phase === "running"}>
            {phase === "running" ? ui.buttons.searching : ui.buttons.search}
          </button>
        </form>
        <div className="chips">
          {history.map((item) => (
            <button
              key={item.url}
              type="button"
              className="chip"
              title={item.url}
              disabled={phase === "running"}
              onClick={() => search(item.url)}
            >
              {item.url}
            </button>
          ))}
        </div>
      </div>

      {phase === "idle" ? (
        <HowSteps title={ui.states.howTitle} steps={ui.states.howSteps} />
      ) : null}

      {phase === "running" ? (
        <div className="run" aria-live="polite">
          <BrandScan startTime={scanStartTime || undefined} />
        </div>
      ) : null}

      {phase === "error" ? (
        <div className="state state-error" role="alert">
          <strong>{ui.finder.searchStopped}</strong>
          {error}
        </div>
      ) : null}

      {phase === "done" && result ? <ResultView result={result} /> : null}

      {phase === "done" && result && (result.presetLinks?.length ?? 0) > 0 ? (
        <FoundToast count={result.presetLinks?.length ?? 0} />
      ) : null}
      </div>
    </>
  );
}
