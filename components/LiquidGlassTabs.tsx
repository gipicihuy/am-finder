"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

type UseLiquidGlassTabsOptions<T extends string> = {
  value: T;
  options: readonly [T, T];
  itemSelector: string;
  activeSelector: string;
  onChange: (next: T) => void;
  deps?: readonly unknown[];
};

function applyGlassVars(
  el: HTMLElement,
  x: number,
  w: number,
  sx: number,
  sy: number,
  skew: number,
  sheenX: number,
  sheenY: number,
) {
  el.style.setProperty("--seg-x", `${x.toFixed(2)}px`);
  el.style.setProperty("--seg-w", `${w.toFixed(2)}px`);
  el.style.setProperty("--seg-sx", sx.toFixed(4));
  el.style.setProperty("--seg-sy", sy.toFixed(4));
  el.style.setProperty("--seg-skew", `${skew.toFixed(2)}deg`);
  el.style.setProperty("--seg-sheen-x", `${sheenX.toFixed(2)}px`);
  el.style.setProperty("--seg-sheen-y", `${sheenY.toFixed(2)}px`);
}

export function LiquidGlassDefs() {
  return (
    <svg className="mode-tab-svg-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter id="mode-tab-liquid-glass" x="-15%" y="-15%" width="130%" height="130%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.015 0.036"
            numOctaves="2"
            seed="7"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter id="demo-nav-item-warp" x="-20%" y="-30%" width="140%" height="160%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.02 0.045"
            numOctaves="1"
            seed="3"
            result="item-warp"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="item-warp"
            scale="1.6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

export function LiquidGlassPill() {
  return (
    <span className="mode-tab-glass" aria-hidden="true">
      <span className="mode-tab-glass-refract" />
      <span className="mode-tab-glass-sheen" />
      <span className="mode-tab-glass-rim" />
      <span className="mode-tab-glass-chroma" />
    </span>
  );
}

export function useLiquidGlassTabs<T extends string>({
  value,
  options,
  itemSelector,
  activeSelector,
  onChange,
  deps = [],
}: UseLiquidGlassTabsOptions<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const winCleanupRef = useRef<(() => void) | null>(null);
  const latestRef = useRef({ value, options, itemSelector, activeSelector, onChange });
  latestRef.current = { value, options, itemSelector, activeSelector, onChange };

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

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const place = () => {
      if (dragRef.current.dragging || dragRef.current.springing) return;
      const active = el.querySelector<HTMLElement>(latestRef.current.activeSelector);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, ...deps]);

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
      const el = containerRef.current;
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
        const targetSkew = reduced ? 0 : Math.max(-3.2, Math.min(3.2, -d.vx * 0.09));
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

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = containerRef.current;
    if (!el) return;
    const items = el.querySelectorAll<HTMLElement>(latestRef.current.itemSelector);
    const tab0 = items[0];
    const tab1 = items[1];
    const active = el.querySelector<HTMLElement>(latestRef.current.activeSelector);
    if (!tab0 || !tab1 || !active) return;
    if (!active.contains(e.target as Node)) return;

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
      const { value: curVal, options: opts, onChange: commit } = latestRef.current;

      let targetValue: T;
      if (flickVx > 2.2) targetValue = opts[1];
      else if (flickVx < -2.2) targetValue = opts[0];
      else targetValue = progress >= 0.5 ? opts[1] : opts[0];

      const targetTab = targetValue === opts[0] ? tab0 : tab1;
      d.targetX = targetTab.offsetLeft;
      d.targetW = targetTab.offsetWidth;
      d.springing = true;
      startGlassLoop();

      if (targetValue !== curVal) {
        commit(targetValue);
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

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.suppressClick) {
      dragRef.current.suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return {
    containerRef,
    containerProps: {
      onPointerDown,
      onClickCapture,
    },
  };
}
