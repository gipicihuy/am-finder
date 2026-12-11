"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Finder } from "@/components/Finder";
import { HistoryView } from "@/components/HistoryView";
import { LiquidGlassDefs, LiquidGlassPill } from "@/components/LiquidGlassTabs";
import { useUi } from "@/components/LocaleProvider";
import { SectionOrnament } from "@/components/Ornament";

type NavId = "url" | "search" | "history";

const NAV_ITEMS: Array<{ id: NavId; labelKey: "viaUrl" | "find" | "history" }> = [
  { id: "url", labelKey: "viaUrl" },
  { id: "search", labelKey: "find" },
  { id: "history", labelKey: "history" },
];

const PRESSED_BAR_SCALE = 1.045;

// Ikon yang sama persis dengan tab "Via URL" dan "Pencarian" di bagian atas,
// dipakai permanen di bottom nav (bukan cuma saat tab aktif).
function NavLinkIcon() {
  return (
    <svg
      className="demo-bnav-top-icon"
      viewBox="0 0 48 48"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g transform="scale(2)">
        <path
          d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"
          className="ic-fg"
          strokeWidth="1.9"
        />
        <path
          d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
          className="ic-ac"
          strokeWidth="1.9"
        />
      </g>
    </svg>
  );
}

function NavSearchIcon() {
  return (
    <svg
      className="demo-bnav-top-icon"
      viewBox="0 0 48 48"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="20.5" cy="20.5" r="13.5" className="ic-fg" strokeWidth="3.3" />
      <path d="M30.1 30.1 43 43" className="ic-fg" strokeWidth="3.9" />
      <g transform="translate(20.5 20.5) scale(0.62) translate(-24 -24)">
        <g
          transform="translate(24 24) scale(0.8) translate(-24 -25.7)"
          className="ic-ac"
          strokeWidth="3.8"
        >
          <path d="M43.5,28.3294a19.5,19.5,0,0,0-39,0" />
          <path d="M18.4694,32.593a6.9229,6.9229,0,0,0,9.79-9.7905" />
          <path d="M23.25,39.1706a11.2273,11.2273,0,1,0,0-22.4545" />
          <path d="M34.6024,38.2223a14.6374,14.6374,0,1,0-20.7-20.7" />
        </g>
      </g>
    </svg>
  );
}

function NavIcon({ id }: { id: NavId }) {
  let outline: ReactNode;
  let filled: ReactNode;

  if (id === "url") {
    outline = <NavLinkIcon />;
    filled = <NavLinkIcon />;
  } else if (id === "search") {
    outline = <NavSearchIcon />;
    filled = <NavSearchIcon />;
  } else {
    outline = (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
    filled = (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-1 3h2v5.3l3.35 1.95-1 1.72L11 12.45V6Z"
        />
      </svg>
    );
  }

  return (
    <span className="demo-bnav-icon" aria-hidden="true">
      <span className="demo-bnav-icon-outline">{outline}</span>
      <span className="demo-bnav-icon-fill">{filled}</span>
    </span>
  );
}

function applyVars(
  el: HTMLElement,
  x: number,
  w: number,
  sx: number,
  sy: number,
  sheenX: number,
  sheenY: number,
) {
  el.style.setProperty("--seg-x", `${x.toFixed(2)}px`);
  el.style.setProperty("--seg-w", `${w.toFixed(2)}px`);
  el.style.setProperty("--seg-sx", sx.toFixed(4));
  el.style.setProperty("--seg-sy", sy.toFixed(4));
  el.style.setProperty("--seg-sheen-x", `${sheenX.toFixed(2)}px`);
  el.style.setProperty("--seg-sheen-y", `${sheenY.toFixed(2)}px`);
}

export function DemoBottomNavView() {
  const ui = useUi();
  const [active, setActive] = useState<NavId>("url");
  const navRef = useRef<HTMLDivElement>(null);
  const winCleanupRef = useRef<(() => void) | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const activeRef = useRef<NavId>(active);
  activeRef.current = active;

  const dragRef = useRef({
    active: false,
    dragging: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    baseX: 0,
    rects: [] as Array<{ id: NavId; left: number; width: number }>,
    items: [] as HTMLElement[],
    under: -1,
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
    svx: 0,
    accel: 0,
    squashImpulse: 0,
    moving: false,
    lastMoveTime: 0,
    barShift: 0,
    barVel: 0,
    barTarget: 0,
    pinned: 0,
    sheenX: 0,
    sheenY: 0,
    rafId: 0,
    springing: false,
    tapping: false,
    tapArrive: null as (() => void) | null,
    swept: -1,
    suppressClick: false,
  });

  useLayoutEffect(() => {
    const el = navRef.current;
    if (!el) return undefined;
    const place = () => {
      if (dragRef.current.dragging || dragRef.current.springing) return;
      const btn = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!btn) return;
      applyVars(el, btn.offsetLeft, btn.offsetWidth, 1, 1, 0, 0);
      el.dataset.ready = "1";
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]);

  useEffect(() => {
    const d = dragRef.current;
    return () => {
      winCleanupRef.current?.();
      winCleanupRef.current = null;
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      d.tapArrive = null;
      if (d.rafId) {
        cancelAnimationFrame(d.rafId);
        d.rafId = 0;
      }
    };
  }, []);

  const markUnder = (index: number) => {
    const d = dragRef.current;
    if (d.under === index) return;
    d.items.forEach((item, i) => {
      if (i === index) item.dataset.under = "1";
      else delete item.dataset.under;
    });
    d.under = index;
  };

  const markSwept = (index: number) => {
    const d = dragRef.current;
    if (d.swept === index) return;
    d.items.forEach((item, i) => {
      if (i === index) item.dataset.swept = "1";
      else delete item.dataset.swept;
    });
    d.swept = index;
  };

  const startLoop = () => {
    const d = dragRef.current;
    if (d.rafId) return;
    d.lastFrameTime = performance.now();
    const tick = (now: number) => {
      const el = navRef.current;
      if (!el) {
        d.rafId = 0;
        return;
      }
      const dt = Math.min(2.5, Math.max(0.4, (now - d.lastFrameTime) / 16.667));
      d.lastFrameTime = now;

      if (d.dragging) {
        const follow = 1 - Math.pow(1 - 0.42, dt);
        const prevX = d.currentX;
        d.currentX += (d.targetX - d.currentX) * follow;
        d.currentW += (d.targetW - d.currentW) * follow;
        const moveVel = (d.currentX - prevX) / dt;
        const speed = Math.abs(d.vx * 0.6 + moveVel * 0.4);

        // Jari berhenti mendadak -> picu squash sekali.
        if (now - d.lastMoveTime > 90 && d.moving) {
          d.moving = false;
          d.squashImpulse = Math.max(d.squashImpulse, 0.85);
        }
        d.squashImpulse *= Math.pow(0.93, dt);
        d.accel *= Math.pow(0.9, dt);

        const stretch = Math.min(1, Math.max(0, (speed - 1.1) / 14));
        const squash = Math.min(
          1,
          Math.max(d.squashImpulse, Math.abs(d.accel) * 0.04),
        );
        const targetSx = Math.min(
          1.18,
          Math.max(0.8, 1 + 0.19 * stretch * (1 - squash) - 0.19 * squash),
        );

        // Spring deformasi: cepat menuju target tapi sedikit overshoot saja.
        const sdt = Math.min(1.6, dt);
        d.svx += (targetSx - d.sx) * 0.2 * sdt;
        d.svx *= Math.pow(0.78, sdt);
        d.sx += d.svx * sdt;
        d.sx = Math.max(0.79, Math.min(1.2, d.sx));
        d.sy = 1 - (d.sx - 1) * 0.45;

        // Latar bar ikut tertarik di ujung. Tombol tidak ikut bergeser.
        d.barVel += (d.barTarget - d.barShift) * 0.2 * sdt;
        d.barVel *= Math.pow(0.86, sdt);
        d.barShift += d.barVel * sdt;
        el.style.setProperty("--bar-shift", `${d.barShift.toFixed(2)}px`);
        el.style.setProperty(
          "--bar-stretch",
          `${(1 + Math.abs(d.barShift) * 0.0055).toFixed(4)}`,
        );

        const center = d.currentX + d.currentW / 2;
        let nearest = 0;
        let nearestDist = Infinity;
        d.rects.forEach((r, i) => {
          const dist = Math.abs(r.left + r.width / 2 - center);
          if (dist < nearestDist) {
            nearestDist = dist;
            nearest = i;
          }
        });
        markUnder(nearest);

        const minX = d.rects[0]?.left ?? 0;
        const maxX = d.rects[d.rects.length - 1]?.left ?? 1;
        const span = Math.max(1, maxX - minX);
        const progress = Math.max(0, Math.min(1, (d.currentX - minX) / span));
        const targetSheenX =
          (progress - 0.5) * 30 + Math.max(-20, Math.min(20, d.vx * 0.7));
        const targetSheenY = Math.min(4, speed * 0.14);

        const ease = 1 - Math.pow(1 - 0.34, dt);
        d.sheenX += (targetSheenX - d.sheenX) * ease;
        d.sheenY += (targetSheenY - d.sheenY) * ease;
        d.vx *= Math.pow(0.86, dt);

        applyVars(el, d.currentX, d.currentW, d.sx, d.sy, d.sheenX, d.sheenY);
        d.rafId = requestAnimationFrame(tick);
        return;
      }

      if (d.tapping) {
        const follow = 1 - Math.pow(1 - 0.56, dt);
        d.currentX += (d.targetX - d.currentX) * follow;
        d.currentW += (d.targetW - d.currentW) * follow;

        const center = d.currentX + d.currentW / 2;
        let nearest = 0;
        let nearestDist = Infinity;
        d.rects.forEach((r, i) => {
          const dist = Math.abs(r.left + r.width / 2 - center);
          if (dist < nearestDist) {
            nearestDist = dist;
            nearest = i;
          }
        });
        markSwept(nearest);

        applyVars(el, d.currentX, d.currentW, 1, 1, 0, 0);

        const done =
          Math.abs(d.targetX - d.currentX) < 0.5 &&
          Math.abs(d.targetW - d.currentW) < 0.5;
        if (done) {
          applyVars(el, d.targetX, d.targetW, 1, 1, 0, 0);
          d.tapping = false;
          d.rafId = 0;
          markSwept(-1);
          const arrive = d.tapArrive;
          d.tapArrive = null;
          arrive?.();
          return;
        }
        d.rafId = requestAnimationFrame(tick);
        return;
      }

      if (d.springing) {
        const stiffness = 0.2;
        const damping = 0.72;
        const forceX = (d.targetX - d.currentX) * stiffness;
        const forceW = (d.targetW - d.currentW) * stiffness;
        d.vx = (d.vx + forceX * dt) * Math.pow(damping, dt);
        d.vw = (d.vw + forceW * dt) * Math.pow(damping, dt);
        d.currentX += d.vx * dt;
        d.currentW += d.vw * dt;

        const sdt = Math.min(1.6, dt);
        d.svx += (1 - d.sx) * 0.18 * sdt;
        d.svx *= Math.pow(0.78, sdt);
        d.sx += d.svx * sdt;
        d.sy = 1 - (d.sx - 1) * 0.45;
        d.barVel += (0 - d.barShift) * 0.2 * sdt;
        d.barVel *= Math.pow(0.86, sdt);
        d.barShift += d.barVel * sdt;
        el.style.setProperty("--bar-shift", `${d.barShift.toFixed(2)}px`);
        el.style.setProperty(
          "--bar-stretch",
          `${(1 + Math.abs(d.barShift) * 0.0055).toFixed(4)}`,
        );

        const settle = 1 - Math.pow(1 - 0.25, dt);
        d.sheenX += (0 - d.sheenX) * settle;
        d.sheenY += (0 - d.sheenY) * settle;

        applyVars(el, d.currentX, d.currentW, d.sx, d.sy, d.sheenX, d.sheenY);

        const done =
          Math.abs(d.targetX - d.currentX) < 0.15 &&
          Math.abs(d.targetW - d.currentW) < 0.15 &&
          Math.abs(d.vx) < 0.06 &&
          Math.abs(d.sx - 1) < 0.01 &&
          Math.abs(d.svx) < 0.02 &&
          Math.abs(d.barShift) < 0.15 &&
          Math.abs(d.barVel) < 0.15;

        if (done) {
          applyVars(el, d.targetX, d.targetW, 1, 1, 0, 0);
          el.style.setProperty("--bar-shift", "0px");
          el.style.setProperty("--bar-stretch", "1");
          d.barShift = 0;
          d.barVel = 0;
          d.sx = 1;
          d.sy = 1;
          d.svx = 0;
          d.springing = false;
          d.rafId = 0;
          markUnder(-1);
          delete el.dataset.dragging;
          delete el.dataset.settling;
          delete el.dataset.tapped;
          return;
        }
        d.rafId = requestAnimationFrame(tick);
        return;
      }

      d.rafId = 0;
    };
    d.rafId = requestAnimationFrame(tick);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = navRef.current;
    if (!el) return;
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
    delete el.dataset.tapped;
    const buttons = Array.from(el.querySelectorAll<HTMLElement>(".demo-bnav-item"));
    const rects = buttons.map((b, idx) => ({
      id: NAV_ITEMS[idx].id,
      left: b.offsetLeft,
      width: b.offsetWidth,
    }));
    const activeBtn = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!rects.length || !activeBtn) return;
    if (!activeBtn.contains(e.target as Node)) return;

    winCleanupRef.current?.();
    winCleanupRef.current = null;

    const d = dragRef.current;
    const wasAnimating = d.springing || d.tapping || el.dataset.tapped === "1";
    if (d.rafId) {
      cancelAnimationFrame(d.rafId);
      d.rafId = 0;
    }
    delete el.dataset.tapping;
    delete el.dataset.settling;
    d.tapArrive = null;
    markSwept(-1);
    markUnder(-1);
    d.active = true;
    d.dragging = false;
    d.springing = false;
    d.tapping = false;
    d.suppressClick = false;
    d.pointerId = e.pointerId;
    d.startX = e.clientX;
    d.startY = e.clientY;
    d.lastClientX = e.clientX;
    d.lastTime = performance.now();
    d.rects = rects;
    d.items = buttons;
    d.under = -1;
    d.baseX = wasAnimating ? d.currentX : activeBtn.offsetLeft;
    d.currentX = d.baseX;
    d.currentW = wasAnimating ? d.currentW : activeBtn.offsetWidth;
    d.targetX = d.baseX;
    d.targetW = d.currentW;
    d.vx = 0;
    d.vw = 0;
    d.svx = 0;
    d.sx = 1;
    d.sy = 1;
    d.accel = 0;
    d.squashImpulse = 0;
    d.moving = false;
    d.lastMoveTime = 0;
    d.barShift = 0;
    d.barVel = 0;
    d.barTarget = 0;
    d.pinned = 0;
    el.style.setProperty("--bar-shift", "0px");
    el.style.setProperty("--bar-stretch", "1");
    applyVars(el, d.currentX, d.currentW, 1, 1, 0, 0);
    el.dataset.ready = "1";
    el.dataset.pressed = "1";

    const onMove = (ev: PointerEvent) => {
      if (!d.active || ev.pointerId !== d.pointerId) return;
      const dx = (ev.clientX - d.startX) / PRESSED_BAR_SCALE;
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
        d.squashImpulse = 1;
        d.moving = true;
        d.lastMoveTime = performance.now();
        el.dataset.dragging = "1";
      }

      const now = performance.now();
      const minX = d.rects[0].left;
      const maxX = d.rects[d.rects.length - 1].left;
      const rawX = d.baseX + dx;

      // Dead zone: abaikan gerak mikro/jitter supaya kapsul tidak bergetar,
      // terutama saat ditahan mentok di ujung kiri/kanan bar.
      const pinnedNow =
        rawX < minX - 0.5 ? -1 : rawX > maxX + 0.5 ? 1 : 0;
      const deadZone = pinnedNow !== 0 ? 2.6 : 1.4;
      const stepDx = ev.clientX - d.lastClientX;
      if (Math.abs(stepDx) < deadZone) return;
      d.pinned = pinnedNow;

      const dtMs = Math.max(8, now - d.lastTime);
      const instVx =
        ((ev.clientX - d.lastClientX) / PRESSED_BAR_SCALE / dtMs) * 16.667;
      const prevSmooth = d.vx;
      d.vx = d.vx * 0.55 + instVx * 0.45;
      const dv = d.vx - prevSmooth;
      d.accel = d.accel * 0.55 + (dv / Math.max(0.5, dtMs / 16.667)) * 0.45;
      if (prevSmooth * instVx < 0 && Math.abs(instVx) > 2.6) {
        d.squashImpulse = Math.max(d.squashImpulse, 0.95);
      }
      d.lastMoveTime = now;
      d.moving = true;
      d.lastClientX = ev.clientX;
      d.lastTime = now;

      const rubber = (over: number) => (over * 18) / (over + 30);
      let clampedX = rawX;
      if (rawX < minX) {
        clampedX = minX - rubber(minX - rawX);
        d.barTarget = -Math.min(6, (minX - rawX) * 0.5);
      } else if (rawX > maxX) {
        clampedX = maxX + rubber(rawX - maxX);
        d.barTarget = Math.min(6, (rawX - maxX) * 0.5);
      } else {
        d.barTarget = 0;
      }

      let targetW = d.rects[0].width;
      for (let i = 0; i < d.rects.length - 1; i++) {
        const a = d.rects[i];
        const b = d.rects[i + 1];
        if (clampedX >= a.left && clampedX <= b.left) {
          const t = (clampedX - a.left) / Math.max(1, b.left - a.left);
          targetW = a.width + (b.width - a.width) * t;
          break;
        }
        if (clampedX > b.left) targetW = b.width;
      }

      d.targetX = clampedX;
      d.targetW = targetW;
      startLoop();
    };

    const onEnd = (ev: PointerEvent) => {
      if (!d.active || ev.pointerId !== d.pointerId) return;
      d.active = false;
      delete el.dataset.pressed;
      winCleanupRef.current?.();
      winCleanupRef.current = null;

      if (!d.dragging) return;
      d.dragging = false;

      const flickVx = performance.now() - d.lastTime < 90 ? d.vx : 0;
      const projectedCenter = d.currentX + d.currentW / 2 + flickVx * 6;
      let best = d.rects[0];
      let bestDist = Infinity;
      for (const r of d.rects) {
        const dist = Math.abs(r.left + r.width / 2 - projectedCenter);
        if (dist < bestDist) {
          bestDist = dist;
          best = r;
        }
      }

      d.targetX = best.left;
      d.targetW = best.width;
      d.barTarget = 0;
      d.pinned = 0;
      d.moving = false;
      delete el.dataset.dragging;
      el.dataset.settling = "1";
      markUnder(-1);
      markSwept(-1);
      d.springing = true;
      startLoop();

      if (best.id !== activeRef.current) {
        setActive(best.id);
      }

      window.setTimeout(() => {
        dragRef.current.suppressClick = false;
      }, 120);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    winCleanupRef.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
  };

  const selectTab = (id: NavId) => {
    if (dragRef.current.suppressClick) return;
    if (id === activeRef.current) {
      setActive(id);
      return;
    }

    const el = navRef.current;
    if (!el) {
      setActive(id);
      return;
    }

    const buttons = Array.from(el.querySelectorAll<HTMLElement>(".demo-bnav-item"));
    const rects = buttons.map((b, idx) => ({
      id: NAV_ITEMS[idx].id,
      left: b.offsetLeft,
      width: b.offsetWidth,
    }));
    const targetIndex = NAV_ITEMS.findIndex((item) => item.id === id);
    const targetRect = rects[targetIndex];
    const activeBtn = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!targetRect || !activeBtn) {
      setActive(id);
      return;
    }

    const d = dragRef.current;
    const wasAnimating =
      d.tapping || d.springing || d.dragging || el.dataset.tapped === "1";
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
    if (d.rafId) {
      cancelAnimationFrame(d.rafId);
      d.rafId = 0;
    }

    buttons.forEach((item) => {
      delete item.dataset.under;
      delete item.dataset.swept;
    });

    d.active = false;
    d.dragging = false;
    d.springing = false;
    d.tapping = false;
    d.tapArrive = null;
    d.pointerId = -1;
    d.under = -1;
    d.swept = -1;
    d.rects = rects;
    d.items = buttons;
    d.currentX = wasAnimating ? d.currentX : activeBtn.offsetLeft;
    d.currentW = wasAnimating ? d.currentW : activeBtn.offsetWidth;
    d.targetX = targetRect.left;
    d.targetW = targetRect.width;
    d.vx = 0;
    d.vw = 0;
    d.svx = 0;
    d.sx = 1;
    d.sy = 1;
    d.accel = 0;
    d.squashImpulse = 0;
    d.moving = false;
    d.lastMoveTime = 0;
    d.barShift = 0;
    d.barVel = 0;
    d.barTarget = 0;
    d.sheenX = 0;
    d.sheenY = 0;
    el.style.setProperty("--bar-shift", "0px");
    el.style.setProperty("--bar-stretch", "1");

    delete el.dataset.dragging;
    delete el.dataset.settling;
    delete el.dataset.pressed;
    delete el.dataset.tapped;
    el.dataset.ready = "1";
    el.dataset.tapping = "1";
    applyVars(el, d.currentX, d.currentW, 1, 1, 0, 0);

    d.tapArrive = () => {
      delete el.dataset.tapping;
      d.currentX = targetRect.left;
      d.currentW = targetRect.width;
      applyVars(el, targetRect.left, targetRect.width, 1, 1, 0, 0);
      markUnder(targetIndex);
      el.dataset.tapped = "1";
      setActive(id);

      tapTimerRef.current = window.setTimeout(() => {
        tapTimerRef.current = null;
        if (!el.isConnected) return;
        delete el.dataset.tapped;
        markUnder(-1);
      }, 190);
    };

    d.tapping = true;
    startLoop();
  };

  return (
    <div className="demo-nav-page">
      <LiquidGlassDefs />

      {active === "history" ? (
        <HistoryView />
      ) : (
        <>
          <p className="page-tagline">{ui.home.tagline}</p>
          <h1 className="page-title">
            <span className="section-ornament" aria-hidden="true">
              <SectionOrnament />
            </span>
            {ui.home.title}
          </h1>
          <Finder key={active} initialMode={active === "search" ? "search" : "url"} />
        </>
      )}

      <div className="demo-bnav-dock">
        <div
          ref={navRef}
          className="demo-bnav"
          role="tablist"
          aria-label="Bottom Navigation"
          onPointerDown={handlePointerDown}
          onClickCapture={(e) => {
            if (dragRef.current.suppressClick) {
              dragRef.current.suppressClick = false;
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          <LiquidGlassPill />
          {NAV_ITEMS.map((item) => {
            const selected = item.id === active;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className="demo-bnav-item"
                onClick={() => selectTab(item.id)}
              >
                <span className="demo-bnav-item-inner">
                  <NavIcon id={item.id} />
                  <span>{ui.menu.items[item.labelKey]}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
