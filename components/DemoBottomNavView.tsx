"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LiquidGlassDefs, LiquidGlassPill } from "@/components/LiquidGlassTabs";

type NavId = "url" | "search" | "history" | "saved";

const NAV_ITEMS: Array<{
  id: NavId;
  label: string;
  desc: string;
}> = [
  {
    id: "url",
    label: "Via URL",
    desc: "Tempel link video TikTok atau YouTube untuk ekstrak preset Alight Motion otomatis.",
  },
  {
    id: "search",
    label: "Cari Preset",
    desc: "Cari preset berdasarkan judul lagu, kreator, atau kata kunci populer.",
  },
  {
    id: "history",
    label: "Histori",
    desc: "Daftar preset dan video yang baru saja kamu buka.",
  },
  {
    id: "saved",
    label: "Tersimpan",
    desc: "Koleksi preset favorit yang disimpan supaya gampang dibuka ulang.",
  },
];

const PREVIEW_CARDS = [
  {
    title: "JJ Velocity Smooth 60fps",
    author: "@zyn.presets",
    tag: "5MB",
    accent: "linear-gradient(135deg, #05faa8 0%, #0ea5e9 100%)",
  },
  {
    title: "Sad Aesthetic Blur Shake",
    author: "@kaze.am",
    tag: "XML",
    accent: "linear-gradient(135deg, #a855f7 0%, #ec4899 100%)",
  },
  {
    title: "Jedag Jedug Beat Drop",
    author: "@alvaro.fx",
    tag: "5MB",
    accent: "linear-gradient(135deg, #f97316 0%, #eab308 100%)",
  },
  {
    title: "Coloring Warm Cinematic",
    author: "@lune.edit",
    tag: "XML",
    accent: "linear-gradient(135deg, #10b981 0%, #14b8a6 100%)",
  },
  {
    title: "Text Typography 3D Sway",
    author: "@givy.am",
    tag: "5MB",
    accent: "linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)",
  },
  {
    title: "Retro VHS Glitch Intro",
    author: "@revan.preset",
    tag: "XML",
    accent: "linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)",
  },
];

function NavIcon({ id }: { id: NavId }) {
  if (id === "url") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </svg>
    );
  }
  if (id === "search") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-4-4" />
      </svg>
    );
  }
  if (id === "history") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function applyVars(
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

export function DemoBottomNavView() {
  const [active, setActive] = useState<NavId>("url");
  const navRef = useRef<HTMLDivElement>(null);
  const winCleanupRef = useRef<(() => void) | null>(null);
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
    const el = navRef.current;
    if (!el) return undefined;
    const place = () => {
      if (dragRef.current.dragging || dragRef.current.springing) return;
      const btn = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!btn) return;
      applyVars(el, btn.offsetLeft, btn.offsetWidth, 1, 1, 0, 0, 0);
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
      if (d.rafId) {
        cancelAnimationFrame(d.rafId);
        d.rafId = 0;
      }
    };
  }, []);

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
        const follow = 1 - Math.pow(1 - 0.55, dt);
        const prevX = d.currentX;
        d.currentX += (d.targetX - d.currentX) * follow;
        d.currentW += (d.targetW - d.currentW) * follow;
        const moveVel = (d.currentX - prevX) / dt;
        const speed = Math.abs(d.vx * 0.55 + moveVel * 0.45);
        const targetSx = 1.02 + Math.min(0.08, speed * 0.0026);
        const targetSy = 1.02 - Math.min(0.035, speed * 0.0012);
        const targetSkew = Math.max(-3.4, Math.min(3.4, -d.vx * 0.09));

        const minX = d.rects[0]?.left ?? 0;
        const maxX = d.rects[d.rects.length - 1]?.left ?? 1;
        const span = Math.max(1, maxX - minX);
        const progress = Math.max(0, Math.min(1, (d.currentX - minX) / span));
        const targetSheenX = (progress - 0.5) * 30 + Math.max(-20, Math.min(20, d.vx * 0.7));
        const targetSheenY = Math.min(4, speed * 0.14);

        const ease = 1 - Math.pow(1 - 0.34, dt);
        d.sx += (targetSx - d.sx) * ease;
        d.sy += (targetSy - d.sy) * ease;
        d.skew += (targetSkew - d.skew) * ease;
        d.sheenX += (targetSheenX - d.sheenX) * ease;
        d.sheenY += (targetSheenY - d.sheenY) * ease;
        d.vx *= Math.pow(0.86, dt);

        applyVars(el, d.currentX, d.currentW, d.sx, d.sy, d.skew, d.sheenX, d.sheenY);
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

        const settle = 1 - Math.pow(1 - 0.25, dt);
        const velStretch = Math.min(0.04, Math.abs(d.vx) * 0.002);
        d.sx += (1 + velStretch - d.sx) * settle;
        d.sy += (1 - velStretch * 0.5 - d.sy) * settle;
        d.skew += (Math.max(-2.2, Math.min(2.2, -d.vx * 0.08)) - d.skew) * settle;
        d.sheenX += (0 - d.sheenX) * settle;
        d.sheenY += (0 - d.sheenY) * settle;

        applyVars(el, d.currentX, d.currentW, d.sx, d.sy, d.skew, d.sheenX, d.sheenY);

        const done =
          Math.abs(d.targetX - d.currentX) < 0.15 &&
          Math.abs(d.targetW - d.currentW) < 0.15 &&
          Math.abs(d.vx) < 0.06 &&
          Math.abs(d.sx - 1) < 0.002 &&
          Math.abs(d.skew) < 0.05;

        if (done) {
          applyVars(el, d.targetX, d.targetW, 1, 1, 0, 0, 0);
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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = navRef.current;
    if (!el) return;
    const buttons = Array.from(el.querySelectorAll<HTMLElement>(".demo-bnav-item"));
    const rects = buttons.map((b, idx) => ({
      id: NAV_ITEMS[idx].id,
      left: b.offsetLeft,
      width: b.offsetWidth,
    }));
    const activeBtn = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!rects.length || !activeBtn) return;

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
    d.rects = rects;
    d.baseX = wasSpringing ? d.currentX : activeBtn.offsetLeft;
    d.currentX = d.baseX;
    d.currentW = wasSpringing ? d.currentW : activeBtn.offsetWidth;
    d.targetX = d.baseX;
    d.targetW = d.currentW;
    d.vx = 0;
    d.vw = 0;
    el.dataset.ready = "1";
    el.dataset.pressed = "1";

    const onMove = (ev: PointerEvent) => {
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

      const minX = d.rects[0].left;
      const maxX = d.rects[d.rects.length - 1].left;
      const rawX = d.baseX + dx;
      const rubber = (over: number) => (over * 18) / (over + 30);
      let clampedX = rawX;
      if (rawX < minX) clampedX = minX - rubber(minX - rawX);
      else if (rawX > maxX) clampedX = maxX + rubber(rawX - maxX);

      // Interpolate width between nearest neighbor tabs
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

  const currentTab = NAV_ITEMS.find((item) => item.id === active) || NAV_ITEMS[0];

  return (
    <div className="demo-nav-page">
      <LiquidGlassDefs />

      <div className="demo-nav-hero">
        <span className="demo-nav-pill-tag">Private Demo • Liquid Glass Bottom Nav</span>
        <h2 className="demo-nav-title">{currentTab.label}</h2>
        <p className="demo-nav-desc">{currentTab.desc}</p>
        <p className="demo-nav-hint">
          Scroll halaman ke bawah lalu tahan & geser tombol kaca di bawah untuk melihat efek refraksi di atas kartu berwarna.
        </p>
      </div>

      <div className="demo-nav-feed">
        {PREVIEW_CARDS.map((card, i) => (
          <div key={card.title} className="demo-nav-card">
            <div className="demo-nav-card-art" style={{ background: card.accent }}>
              <span className="demo-nav-card-idx">{String(i + 1).padStart(2, "0")}</span>
              <span className="demo-nav-card-tag">{card.tag}</span>
            </div>
            <div className="demo-nav-card-meta">
              <div className="demo-nav-card-title">{card.title}</div>
              <div className="demo-nav-card-author">{card.author}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="demo-bnav-dock">
        <div
          ref={navRef}
          className="demo-bnav"
          role="tablist"
          aria-label="Demo Liquid Glass Bottom Navigation"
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
                onClick={() => setActive(item.id)}
              >
                <NavIcon id={item.id} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
