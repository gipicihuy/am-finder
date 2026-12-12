"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactElement } from "react";

/* Liquid glass tab bar (port dari liquid-tabbar). Class di-prefix "lgt-" supaya
   tidak bentrok dengan CSS lain. Geometri dihitung di "stage" 862x226 lalu di-scale. */

export interface LiquidTabDefinition {
  id: string;
  label: string;
  Icon: (props: { filled?: boolean }) => ReactElement;
}
type TabDefinition = LiquidTabDefinition;

const STAGE_W = 862;
const STAGE_H = 226;

const BAR = { left: 40, top: 30, width: 782, height: 166 };

const TAB_COUNT = 3;
const TAB_W = BAR.width / TAB_COUNT;

const LENS_REST = { width: 258, height: 148 };
const LENS_PRESSED = { width: 342, height: 186 };

const MAGNIFY = 0.2;
const BEZEL = 42;

const tabCenter = (index: number) => TAB_W * index + TAB_W / 2;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const nearestTab = (x: number) =>
  clamp(Math.round((x - TAB_W / 2) / TAB_W), 0, TAB_COUNT - 1);

const minLensX = tabCenter(0) - 8;
const maxLensX = tabCenter(TAB_COUNT - 1) + 8;


const LENS_FILTER_ID = "lgt-lens-refraction";

const SCALE_R = 104;
const SCALE_G = 78;
const SCALE_B = 56;

function buildDisplacementMap(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const image = ctx.createImageData(width, height);
  const radius = height / 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const qx = Math.min(Math.max(px, radius), width - radius);
      const vx = px - qx;
      const vy = py - radius;
      const dist = Math.hypot(vx, vy);
      const depth = radius - dist;
      let dx = 0;
      let dy = 0;
      if (depth < BEZEL && dist > 0.0001) {
        const t = 1 - Math.max(depth, 0) / BEZEL;
        const strength = t * t * t;
        dx = (vx / dist) * strength;
        dy = (vy / dist) * strength;
      }
      const i = (y * width + x) * 4;
      image.data[i] = Math.round(127.5 + dx * 127.5);
      image.data[i + 1] = Math.round(127.5 + dy * 127.5);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

const channel = (r: number, g: number, b: number) =>
  `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`;

function LiquidGlassFilter() {
  const imageRef = useRef<SVGFEImageElement>(null);

  useEffect(() => {
    const url = buildDisplacementMap(LENS_PRESSED.width, LENS_PRESSED.height);
    const node = imageRef.current;
    if (!node || !url) return;
    node.setAttribute("href", url);
    node.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", url);
  }, []);

  const w = LENS_PRESSED.width;
  const h = LENS_PRESSED.height;

  return (
    <svg className="lgt-filter-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter
          id={LENS_FILTER_ID}
          filterUnits="userSpaceOnUse"
          primitiveUnits="userSpaceOnUse"
          x="0"
          y="0"
          width={w}
          height={h}
          colorInterpolationFilters="sRGB"
        >
          <feImage ref={imageRef} x="0" y="0" width={w} height={h} preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={SCALE_R} xChannelSelector="R" yChannelSelector="G" result="dispR" />
          <feColorMatrix in="dispR" type="matrix" values={channel(1, 0, 0)} result="chR" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={SCALE_G} xChannelSelector="R" yChannelSelector="G" result="dispG" />
          <feColorMatrix in="dispG" type="matrix" values={channel(0, 1, 0)} result="chG" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={SCALE_B} xChannelSelector="R" yChannelSelector="G" result="dispB" />
          <feColorMatrix in="dispB" type="matrix" values={channel(0, 0, 1)} result="chB" />
          <feBlend in="chR" in2="chG" mode="screen" result="rg" />
          <feBlend in="rg" in2="chB" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
}


interface TabBarProps {
  tabs: TabDefinition[];
  active: number;
  onChange: (index: number) => void;
}

interface Motion {
  x: number;
  vx: number;
  p: number;
  vp: number;
  tx: number;
  tp: number;
  b: number;
  vb: number;
  tb: number;
  s: number;
  vs: number;
  pv: number;
}

const STEP = 1 / 240;
const KX = 420;
const CX = 2 * 0.68 * Math.sqrt(KX);
const KS = 300;
const CS = 2 * 0.3 * Math.sqrt(KS);
const STRETCH_VEL = 900;
const STRETCH_ACCEL = 40000;
const STRETCH_GAIN = 0.32;
const STRETCH_VOLUME = 0.65;
const BAR_JELLY = 0.035;
const KP = 460;
const CP = 2 * 0.66 * Math.sqrt(KP);
const KB = 380;
const CB = 2 * 0.72 * Math.sqrt(KB);
const BAR_GROW = 0.036;

function BaseItem({ tab, active }: { tab: TabDefinition; active: boolean }) {
  const { Icon, label } = tab;
  return (
    <div className="lgt-item" role="tab" aria-selected={active}>
      <span className="lgt-icon-wrap">
        <span className="lgt-icon-line">
          <Icon />
        </span>
        <span className="lgt-icon-fill">
          <Icon filled />
        </span>
      </span>
      <span className="lgt-label">{label}</span>
    </div>
  );
}

function LensItem({ tab }: { tab: TabDefinition }) {
  const { Icon, label } = tab;
  return (
    <div className="lgt-item">
      <span className="lgt-icon-wrap">
        <Icon filled />
      </span>
      <span className="lgt-label">{label}</span>
    </div>
  );
}

function TabBar({ tabs, active, onChange }: TabBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const glassRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const motion = useRef<Motion>({
    x: tabCenter(active),
    vx: 0,
    p: 0,
    vp: 0,
    tx: tabCenter(active),
    tp: 0,
    b: 0,
    vb: 0,
    tb: 0,
    s: 0,
    vs: 0,
    pv: 0,
  });
  const filterRef = useRef<SVGFilterElement | null>(null);
  const mode = useRef<"idle" | "drag" | "tap">("idle");
  const tapIndex = useRef(-1);
  const pulse = useRef<number | null>(null);
  const tintRef = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const lastTime = useRef(0);
  const dragging = useRef(false);
  const grab = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;

  const render = useCallback(() => {
    const m = motion.current;
    const lens = lensRef.current;
    const base = baseRef.current;
    const content = contentRef.current;
    if (!lens || !base || !content) return;

    const bc = clamp(m.b, 0, 1.15);
    const bo = clamp(m.b, 0, 1);
    const bulge = clamp(m.s, 0, 1.3);
    const bar = barRef.current;
    if (bar) {
      const origin = 50 - 50 * clamp(m.vx / 800, -1, 1);
      bar.style.transformOrigin = `${origin}% 50%`;
      bar.style.transform = `scale(${1 + BAR_GROW * bc + BAR_JELLY * bulge}, ${1 + BAR_GROW * bc})`;
    }
    if (tintRef.current) tintRef.current.style.opacity = String(bo);

    const pc = clamp(m.p, 0, 1.12);
    const po = clamp(m.p, 0, 1);
    const jelly = clamp(m.s, -1.2, 1.6);
    const sw = 1 + STRETCH_GAIN * jelly;

    const w = lerp(LENS_REST.width, LENS_PRESSED.width, pc) * sw;
    const h = lerp(LENS_REST.height, LENS_PRESSED.height, pc) / Math.pow(sw, STRETCH_VOLUME);
    const left = m.x - w / 2;
    const top = BAR.height / 2 - h / 2;

    if (!filterRef.current) {
      filterRef.current = document.getElementById(LENS_FILTER_ID) as unknown as SVGFilterElement | null;
    }
    const filter = filterRef.current;
    if (filter) {
      const fw = w.toFixed(1);
      const fh = h.toFixed(1);
      filter.setAttribute("width", fw);
      filter.setAttribute("height", fh);
      const image = filter.firstElementChild;
      if (image) {
        image.setAttribute("width", fw);
        image.setAttribute("height", fh);
      }
    }

    lens.style.left = `${left}px`;
    lens.style.top = `${top}px`;
    lens.style.width = `${w}px`;
    lens.style.height = `${h}px`;

    content.style.left = `${-left}px`;
    content.style.top = `${-top}px`;
    const ct = clamp((po - 0.12) / 0.48, 0, 1);
    const c = ct * ct * (3 - 2 * ct);
    content.style.setProperty("--mag", String(1 + MAGNIFY * pc));
    content.style.opacity = String(c);

    if (fillRef.current) fillRef.current.style.opacity = String(1 - po);
    if (glassRef.current) glassRef.current.style.opacity = String(po);

    const items = base.children;
    for (let i = 0; i < items.length; i++) {
      const near = clamp(1 - Math.abs(m.x - tabCenter(i)) / (TAB_W * 0.55), 0, 1);
      (items[i] as HTMLElement).style.setProperty("--fill", String((1 - po) * near));
    }

    if (po < 0.01) {
      base.style.maskImage = "none";
      base.style.webkitMaskImage = "none";
    } else {
      const half = Math.max(0, w / 2 - 20);
      const soft = Math.min(14, half);
      const alpha = 1 - c * c * c * c;
      const a = m.x - half;
      const b = m.x + half;
      const hole = `rgba(0,0,0,${alpha.toFixed(3)})`;
      const mask = `linear-gradient(90deg, #000 ${a}px, ${hole} ${a + soft}px, ${hole} ${b - soft}px, #000 ${b}px)`;
      base.style.maskImage = mask;
      base.style.webkitMaskImage = mask;
    }
  }, []);

  const tick = useCallback(
    (time: number) => {
      const m = motion.current;
      const elapsed = Math.min((time - lastTime.current) / 1000, 0.05);
      lastTime.current = time;
      let remaining = elapsed;
      while (remaining > 0) {
        const dt = Math.min(STEP, remaining);
        m.vx += (-KX * (m.x - m.tx) - CX * m.vx) * dt;
        m.x += m.vx * dt;
        m.vp += (-KP * (m.p - m.tp) - CP * m.vp) * dt;
        m.p += m.vp * dt;
        m.vb += (-KB * (m.b - m.tb) - CB * m.vb) * dt;
        m.b += m.vb * dt;
        const speedAbs = Math.abs(m.vx);
        const accelAbs = dt > 1e-6 ? (speedAbs - m.pv) / dt : 0;
        m.pv = speedAbs;
        const stretchTarget =
          1 - Math.exp(-speedAbs / STRETCH_VEL) + clamp(accelAbs / STRETCH_ACCEL, -0.9, 0.5);
        m.vs += (-KS * (m.s - stretchTarget) - CS * m.vs) * dt;
        m.s += m.vs * dt;
        remaining -= dt;
      }
      render();
      const settled =
        Math.abs(m.x - m.tx) < 0.01 &&
        Math.abs(m.vx) < 0.01 &&
        Math.abs(m.p - m.tp) < 0.0005 &&
        Math.abs(m.vp) < 0.0005 &&
        Math.abs(m.b - m.tb) < 0.0005 &&
        Math.abs(m.vb) < 0.0005 &&
        Math.abs(m.s) < 0.0005 &&
        Math.abs(m.vs) < 0.0005;
      if (settled) {
        m.x = m.tx;
        m.p = m.tp;
        m.b = m.tb;
        m.vx = 0;
        m.vp = 0;
        m.vb = 0;
        m.s = 0;
        m.vs = 0;
        m.pv = 0;
        render();
        frame.current = null;
        return;
      }
      frame.current = requestAnimationFrame(tick);
    },
    [render],
  );

  const kick = useCallback(() => {
    if (frame.current !== null) return;
    lastTime.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  }, [tick]);

  useLayoutEffect(() => {
    render();
  }, [render]);

  useEffect(() => {
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (pulse.current !== null) window.clearTimeout(pulse.current);
    };
  }, []);

  useEffect(() => {
    if (dragging.current) return;
    motion.current.tx = tabCenter(active);
    kick();
  }, [active, kick]);

  const tabAt = (px: number) => clamp(Math.floor(px / TAB_W), 0, TAB_COUNT - 1);

  const toBarX = (clientX: number) => {
    const rect = barRef.current!.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * BAR.width;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const m = motion.current;
    const px = toBarX(event.clientX);
    if (pulse.current !== null) {
      window.clearTimeout(pulse.current);
      pulse.current = null;
    }
    dragging.current = true;
    barRef.current!.setPointerCapture(event.pointerId);
    m.tb = 0;
    m.tp = 0;
    const hit = tabAt(px);
    if (hit === activeRef.current) {
      mode.current = "drag";
      m.tb = 1;
      grab.current = px - m.x;
      m.tx = clamp(px - grab.current, minLensX, maxLensX);
      m.tp = 1;
      m.vs += 2.2;
    } else {
      mode.current = "tap";
      tapIndex.current = hit;
    }
    kick();
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current || mode.current !== "drag") return;
    const px = toBarX(event.clientX);
    motion.current.tx = clamp(px - grab.current, minLensX, maxLensX);
    kick();
  };

  const release = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    const bar = barRef.current!;
    if (bar.hasPointerCapture(event.pointerId)) bar.releasePointerCapture(event.pointerId);
    const m = motion.current;
    m.tb = 0;

    if (mode.current === "drag") {
      const index = nearestTab(m.tx);
      m.tx = tabCenter(index);
      m.tp = 0;
      m.vs -= 1.6;
      if (index !== activeRef.current) onChange(index);
    } else if (mode.current === "tap" && event.type === "pointerup") {
      const index = tabAt(toBarX(event.clientX));
      if (index === tapIndex.current) {
        m.tx = tabCenter(index);
        m.tp = 1;
        m.tb = 0.55;
        onChange(index);
        pulse.current = window.setTimeout(() => {
          motion.current.tp = 0;
          motion.current.tb = 0;
          pulse.current = null;
          kick();
        }, 230);
      }
    }
    mode.current = "idle";
    kick();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") onChange(Math.min(active + 1, TAB_COUNT - 1));
    if (event.key === "ArrowLeft") onChange(Math.max(active - 1, 0));
  };

  return (
    <div
      className="lgt-bar"
      ref={barRef}
      role="tablist"
      tabIndex={0}
      style={{ left: BAR.left, top: BAR.top, width: BAR.width, height: BAR.height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={onKeyDown}
    >
      <div className="lgt-bar-glass" />
      <div className="lgt-bar-tint" ref={tintRef} />
      <div className="lgt-items lgt-base" ref={baseRef} style={{ width: BAR.width, height: BAR.height }}>
        {tabs.map((tab, index) => (
          <BaseItem key={tab.id} tab={tab} active={index === active} />
        ))}
      </div>
      <div className="lgt-lens" ref={lensRef}>
        <div className="lgt-lens-fill" ref={fillRef} />
        <div className="lgt-lens-glass" ref={glassRef} />
        <div className="lgt-lens-content" ref={contentRef} style={{ width: BAR.width, height: BAR.height }}>
          <div className="lgt-items" style={{ width: BAR.width, height: BAR.height }}>
            {tabs.map((tab) => (
              <LensItem key={tab.id} tab={tab} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}


export function LiquidTabBar({
  tabs,
  active,
  onChange,
}: {
  tabs: LiquidTabDefinition[];
  active: number;
  onChange: (index: number) => void;
}) {
  const [scale, setScale] = useState(0.38);

  useLayoutEffect(() => {
    const compute = () => {
      const barW = Math.min(window.innerWidth - 56, 300);
      setScale(Math.max(0.2, barW / BAR.width));
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, []);

  return (
    <div className="lgt-dock">
      <LiquidGlassFilter />
      <div className="lgt-frame" style={{ width: STAGE_W * scale, height: STAGE_H * scale }}>
        <div className="lgt-stage" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}>
          <TabBar tabs={tabs} active={active} onChange={onChange} />
        </div>
      </div>
    </div>
  );
}
