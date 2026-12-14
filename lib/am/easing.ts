import type { AmAnimatedProp } from "./types";

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function solveCubicBezier(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const mt = 1 - t;
    const cx = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t - x;
    const dx = 3 * mt * mt * x1 + 6 * mt * t * (x2 - x1) + 3 * t * t * (1 - x2);
    if (Math.abs(cx) < 1e-5) break;
    if (Math.abs(dx) < 1e-6) break;
    t = clamp01(t - cx / dx);
  }
  const mt = 1 - t;
  return 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t;
}

export function applyEasing(rawT: number, easingSpec?: string): number {
  const t = clamp01(rawT);
  if (!easingSpec) return t;
  const parts = easingSpec.trim().split(/\s+/);
  const kind = parts[0];

  if (kind === "reverse") {
    const inner = parts.slice(1).join(" ");
    if (inner) {
      return 1 - applyEasing(1 - t, inner);
    }
    return 1 - t;
  }
  if (kind === "cubicBezier" && parts.length >= 5) {
    const x1 = Number(parts[1]);
    const y1 = Number(parts[2]);
    const x2 = Number(parts[3]);
    const y2 = Number(parts[4]);
    if (Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2)) {
      return solveCubicBezier(t, x1, y1, x2, y2);
    }
  }
  if (kind === "step") {
    return t >= 1 ? 1 : 0;
  }
  if (kind === "elastic") {
    if (t === 0 || t === 1) return t;
    const pRaw = Number(parts[1]);
    const p = Number.isFinite(pRaw) && pRaw > 0.05 ? Math.min(1.5, pRaw) : 0.35;
    return Math.pow(2, -10 * t) * Math.sin(((t - p / 4) * (2 * Math.PI)) / p) + 1;
  }
  if (kind === "cyclic") {
    const freq = Number(parts[1]);
    const f = Number.isFinite(freq) && freq > 0 ? freq : 1;
    return 0.5 - 0.5 * Math.cos(t * Math.PI * 2 * f);
  }
  if (kind === "bounce") {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) {
      const u = t - 1.5 / d1;
      return n1 * u * u + 0.75;
    }
    if (t < 2.5 / d1) {
      const u = t - 2.25 / d1;
      return n1 * u * u + 0.9375;
    }
    const u = t - 2.625 / d1;
    return n1 * u * u + 0.984375;
  }
  if (kind === "stair") {
    const stepsRaw = Number(parts[1]);
    const steps = Number.isFinite(stepsRaw) && stepsRaw >= 1 ? Math.floor(stepsRaw) : 4;
    if (t >= 1) return 1;
    return Math.floor(t * steps) / steps;
  }
  return t;
}

export function evaluateNumberProp(prop: AmAnimatedProp<number>, normT: number): number {
  const kfs = prop.keyframes;
  if (!kfs || kfs.length === 0) return Number(prop.value) || 0;
  if (normT <= kfs[0].t) return Number(kfs[0].v) || 0;
  if (normT >= kfs[kfs.length - 1].t) return Number(kfs[kfs.length - 1].v) || 0;

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (normT >= a.t && normT <= b.t) {
      const span = b.t - a.t;
      const u = span <= 1e-6 ? 1 : applyEasing((normT - a.t) / span, b.e ?? a.e);
      const va = Number(a.v) || 0;
      const vb = Number(b.v) || 0;
      return va + (vb - va) * u;
    }
  }
  return Number(prop.value) || 0;
}

/**
 * Integrates an Hz/RPM property from t=0 to tSec (matching Alight Motion's
 * accumulated phase boundary for oscillate/swing/pulsate/shake/spin).
 */
export function integrateNumberProp(
  prop: AmAnimatedProp<number> | undefined,
  tMs: number,
  layerStartMs: number,
  layerEndMs: number,
  fallback: number,
): number {
  const tSec = Math.max(0, tMs / 1000);
  if (!prop) return fallback * tSec;
  if (!prop.keyframes || prop.keyframes.length === 0) {
    const v = Number(prop.value);
    return (Number.isFinite(v) ? v : fallback) * tSec;
  }
  const dur = Math.max(1, layerEndMs - layerStartMs);
  const steps = 48;
  const dt = tSec / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const midMs = (i + 0.5) * dt * 1000;
    const normT = (midMs - layerStartMs) / dur;
    sum += evaluateNumberProp(prop, normT) * dt;
  }
  return sum;
}

export function evaluateVecProp(prop: AmAnimatedProp<number[]>, normT: number): number[] {
  const kfs = prop.keyframes;
  if (!kfs || kfs.length === 0) return prop.value;
  if (normT <= kfs[0].t) return kfs[0].v;
  if (normT >= kfs[kfs.length - 1].t) return kfs[kfs.length - 1].v;

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (normT >= a.t && normT <= b.t) {
      const span = b.t - a.t;
      const u = span <= 1e-6 ? 1 : applyEasing((normT - a.t) / span, b.e ?? a.e);
      const len = Math.max(a.v.length, b.v.length);
      const out = new Array<number>(len);
      for (let j = 0; j < len; j++) {
        const va = a.v[j] ?? 0;
        const vb = b.v[j] ?? 0;
        out[j] = va + (vb - va) * u;
      }
      return out;
    }
  }
  return prop.value;
}

export function evaluateAnyProp(prop: AmAnimatedProp | undefined, normT: number, fallback = 0): number {
  if (!prop) return fallback;
  if (prop.type === "bool") return prop.value ? 1 : 0;
  if (prop.type === "float" || prop.type === "int") {
    return evaluateNumberProp(prop as AmAnimatedProp<number>, normT);
  }
  return fallback;
}
