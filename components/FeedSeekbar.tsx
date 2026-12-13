"use client";

import { memo, useEffect, useRef } from "react";

type Props = {
  /** Video yang sedang aktif di feed (bisa berubah saat user scroll). */
  getVideo: () => HTMLVideoElement | null;
  /** true saat scrubbing mulai, false saat dilepas. Pemilik video yang mengatur play/pause. */
  onScrubChange: (scrubbing: boolean) => void;
  label: string;
};

const THUMB_W = 6;
const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

type Drag = {
  id: number;
  video: HTMLVideoElement;
  left: number;
  width: number;
  ratio: number;
  startX: number;
  startRatio: number;
  applied: number;
  lastSeekAt: number;
};

/**
 * Seekbar gaya TikTok untuk feed video.
 * Semua pembaruan visual langsung ke DOM lewat satu loop requestAnimationFrame (tanpa setState),
 * jadi tidak ada re-render selama video diputar maupun saat scrubbing.
 */
export const FeedSeekbar = memo(function FeedSeekbar({ getVideo, onScrubChange, label }: Props) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const curRef = useRef<HTMLSpanElement>(null);
  const durRef = useRef<HTMLSpanElement>(null);
  const propsRef = useRef({ getVideo, onScrubChange });
  propsRef.current = { getVideo, onScrubChange };

  useEffect(() => {
    const zone = zoneRef.current;
    const fill = fillRef.current;
    const thumb = thumbRef.current;
    const timeEl = timeRef.current;
    const curEl = curRef.current;
    const durEl = durRef.current;
    if (!zone || !fill || !thumb || !timeEl || !curEl || !durEl) return undefined;

    let width = zone.clientWidth;
    let drag: Drag | null = null;
    let hold: { ratio: number; since: number } | null = null;
    let shown = 0;
    let shownVideo: HTMLVideoElement | null = null;
    let ready = false;
    let lastT = 0;
    let visible = false;
    let playedFor = 0;
    const setVisible = (v: boolean) => {
      if (v === visible) return;
      visible = v;
      zone!.classList.toggle("is-shown", v);
    };
    let raf = 0;
    let wFill = -1;
    let wX = -1;
    let wCur = -1;
    let wDur = -1;

    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { width = zone.clientWidth; wX = -1; }) : null;
    ro?.observe(zone);

    function seekTo(video: HTMLVideoElement, t: number, exact: boolean) {
      try {
        const fast = (video as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek;
        if (!exact && typeof fast === "function") fast.call(video, t);
        else video.currentTime = t;
      } catch {
        /* belum bisa di-seek */
      }
    }

    function paintTime(cur: number, dur: number) {
      const c = Math.floor(cur);
      const d = Math.floor(dur);
      if (c !== wCur) {
        wCur = c;
        curEl!.textContent = fmt(c);
        zone!.setAttribute("aria-valuenow", String(Math.round((cur / dur) * 100)));
        zone!.setAttribute("aria-valuetext", `${fmt(c)} / ${fmt(d)}`);
      }
      if (d !== wDur) {
        wDur = d;
        durEl!.textContent = fmt(d);
      }
    }

    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(64, now - (lastT || now));
      lastT = now;

      const video = drag ? drag.video : propsRef.current.getVideo();
      const dur = video && Number.isFinite(video.duration) ? video.duration : 0;
      const isReady = dur > 0;
      if (isReady !== ready) {
        ready = isReady;
        zone!.classList.toggle("is-ready", isReady);
      }
      if (!video || !isReady) {
        shownVideo = null;
        playedFor = 0;
        setVisible(false);
        return;
      }
      if (video !== shownVideo && !drag) {
        // video baru (scroll): bar disembunyikan dan langsung diset tanpa gerak
        setVisible(false);
        playedFor = 0;
        hold = null;
        shown = clamp01(video.currentTime / dur);
        shownVideo = video;
        wFill = -1;
        wX = -1;
      }

      if (drag) {
        // scrub relatif (seperti TikTok): mulai dari posisi putar sekarang, digeser sesuai selisih gerak jari
        shown = drag.ratio;
        setVisible(true);
        const t = shown * dur;
        if (Math.abs(t - drag.applied) > 0.01 && (!video.seeking || now - drag.lastSeekAt > 140)) {
          seekTo(video, t, false);
          drag.applied = t;
          drag.lastSeekAt = now;
        }
        paintTime(t, dur);
      } else {
        const actual = clamp01(video.currentTime / dur);
        if (hold) {
          const settled = !video.seeking && Math.abs(actual - hold.ratio) * dur < 0.6;
          if (settled || now - hold.since > 1500) hold = null;
        }
        if (hold) {
          shown = hold.ratio;
        } else if (actual < shown - 0.003 || Math.abs(actual - shown) > 0.5) {
          // video lain, loop ulang, atau lompat jauh: langsung ke posisi sebenarnya
          shown = actual;
        } else {
          // currentTime naik per frame video; interpolasi menjaga gerak bar tetap halus di 60Hz
          shown += (actual - shown) * (1 - Math.exp(-dt / 70));
        }
        shownVideo = video;
        // bar baru muncul setelah video berjalan sebentar
        if (!video.paused && !video.seeking) playedFor += dt;
        if (playedFor > 1200) setVisible(true);
        paintTime(hold ? hold.ratio * dur : video.currentTime, dur);
      }

      if (Math.abs(shown - wFill) > 0.00015) {
        wFill = shown;
        fill!.style.transform = `scaleX(${shown})`;
      }
      const x = Math.min(Math.max(shown * width - THUMB_W / 2, 0), Math.max(0, width - THUMB_W));
      if (Math.abs(x - wX) > 0.05) {
        wX = x;
        thumb!.style.transform = `translate3d(${x}px, -50%, 0)`;
      }
    }
    raf = requestAnimationFrame(tick);

    function ratioAt(clientX: number, d: Drag) {
      return clamp01(d.startRatio + (clientX - d.startX) / d.width);
    }

    function onDown(e: PointerEvent) {
      if (drag || !ready) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const video = propsRef.current.getVideo();
      if (!video || !(video.duration > 0)) return;
      e.preventDefault();
      const rect = zone!.getBoundingClientRect();
      const d: Drag = { id: e.pointerId, video, left: rect.left, width: Math.max(1, rect.width), ratio: 0, startX: e.clientX, startRatio: clamp01(video.currentTime / video.duration), applied: -1, lastSeekAt: 0 };
      d.ratio = ratioAt(e.clientX, d);
      shown = d.startRatio;
      drag = d;
      hold = null;
      try {
        zone!.setPointerCapture(e.pointerId);
      } catch {
        /* pointer sudah dilepas */
      }
      // timestamp di tengah, tepat di atas baris username kreator
      const host = timeEl!.offsetParent as HTMLElement | null;
      const meta = video.closest(".feed-page")?.querySelector<HTMLElement>(".feed-meta") ?? null;
      if (host && meta) {
        const hr = host.getBoundingClientRect();
        const mr = meta.getBoundingClientRect();
        timeEl!.style.top = `${Math.max(0, mr.top - hr.top - timeEl!.offsetHeight - 14)}px`;
      }
      zone!.classList.add("is-active");
      timeEl!.classList.add("is-on");
      propsRef.current.onScrubChange(true);
      video.pause();
      // tampilkan angka yang benar sejak frame pertama sentuhan
      wCur = -1;
      paintTime(shown * video.duration, video.duration);
    }

    function onMove(e: PointerEvent) {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      drag.ratio = ratioAt(e.clientX, drag);
    }

    function onEnd(e: PointerEvent) {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      try {
        zone!.releasePointerCapture(d.id);
      } catch {
        /* sudah lepas */
      }
      zone!.classList.remove("is-active");
      timeEl!.classList.remove("is-on");
      // posisi terakhir diterapkan persis (bukan perkiraan keyframe)
      seekTo(d.video, shown * d.video.duration, true);
      hold = { ratio: shown, since: performance.now() };
      propsRef.current.onScrubChange(false);
    }

    function onKey(e: KeyboardEvent) {
      const video = propsRef.current.getVideo();
      if (!video || !(video.duration > 0)) return;
      let t: number | null = null;
      if (e.key === "ArrowRight") t = video.currentTime + 5;
      else if (e.key === "ArrowLeft") t = video.currentTime - 5;
      else if (e.key === "Home") t = 0;
      else if (e.key === "End") t = video.duration - 0.1;
      if (t === null) return;
      e.preventDefault();
      t = Math.min(Math.max(t, 0), video.duration);
      seekTo(video, t, true);
      hold = { ratio: t / video.duration, since: performance.now() };
    }

    const block = (e: Event) => e.preventDefault();
    zone.addEventListener("pointerdown", onDown);
    zone.addEventListener("pointermove", onMove);
    zone.addEventListener("pointerup", onEnd);
    zone.addEventListener("pointercancel", onEnd);
    zone.addEventListener("lostpointercapture", onEnd);
    zone.addEventListener("keydown", onKey);
    zone.addEventListener("contextmenu", block);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      zone.removeEventListener("pointerdown", onDown);
      zone.removeEventListener("pointermove", onMove);
      zone.removeEventListener("pointerup", onEnd);
      zone.removeEventListener("pointercancel", onEnd);
      zone.removeEventListener("lostpointercapture", onEnd);
      zone.removeEventListener("keydown", onKey);
      zone.removeEventListener("contextmenu", block);
      if (drag) propsRef.current.onScrubChange(false);
    };
  }, []);

  return (
    <>
      <div ref={timeRef} className="feed-seek-time" aria-hidden="true">
        <span ref={curRef} className="feed-seek-cur">00:00</span>
        <span className="feed-seek-dur">
          {" / "}
          <span ref={durRef}>00:00</span>
        </span>
      </div>
      <div ref={zoneRef} className="feed-seek" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
        <div className="feed-seek-line">
          <div className="feed-seek-track">
            <div ref={fillRef} className="feed-seek-fill" />
          </div>
          <div ref={thumbRef} className="feed-seek-thumb">
            <span />
          </div>
        </div>
      </div>
    </>
  );
});
