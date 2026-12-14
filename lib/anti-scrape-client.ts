"use client";

const DEVICE_KEY = "amfinder:device";
const HANDSHAKE_PATH = "/api/v/9c72e41f";

type Risk = { score: number; reasons: string[] };

let memoryDevice = "";
let risk: Risk = { score: 0, reasons: [] };

export function setClientRisk(score: number, reasons: string[]): void {
  risk = {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: reasons.slice(0, 12),
  };
}

export function getDeviceId(): string {
  if (memoryDevice) return memoryDevice;

  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && saved.length >= 8) {
      memoryDevice = saved;
      return saved;
    }
  } catch {
  }

  const id =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");

  memoryDevice = id;
  try {
    localStorage.setItem(DEVICE_KEY, id);
  } catch {
  }
  return id;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacChain(
  salt: string,
  p: string,
  message: string,
  rounds: number,
  signal?: AbortSignal,
): Promise<string> {
  if (!crypto?.subtle) throw new Error("WebCrypto tidak tersedia");
  const saltKey = await crypto.subtle.importKey(
    "raw",
    hexToBytes(salt) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const derivedKeyBuf = await crypto.subtle.sign(
    "HMAC",
    saltKey,
    new TextEncoder().encode(`${p}:am-pow-v2`) as BufferSource,
  );
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    derivedKeyBuf,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  let value = new TextEncoder().encode(message);
  const total = Math.max(1, Math.min(100_000, Math.floor(rounds)));
  for (let i = 0; i < total; i += 1) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    value = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, value as BufferSource));
  }
  return bytesToHex(value);
}

type BrowserEnv = {
  c: number;
  sw: number;
  sh: number;
  cd: number;
  dpr: number;
  tz: string;
  tzo: number;
  hc: number;
  mtp: number;
  w: boolean;
  d: boolean;
};

function computeCanvasChecksum(salt: string, p: string): number {
  if (typeof document === "undefined") return 0;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 48;
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;

    const color1 = "#" + (salt.slice(0, 6) || "3b82f6");
    const color2 = "#" + (p.slice(0, 6) || "10b981");
    const grad = ctx.createLinearGradient(0, 0, 128, 48);
    grad.addColorStop(0, color1);
    grad.addColorStop(1, color2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 48);

    ctx.shadowColor = "rgba(0,0,0,0.4)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    ctx.font = "14px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("AM:" + salt.slice(0, 8) + ":" + p.slice(0, 4), 10, 28);

    ctx.beginPath();
    ctx.arc(100, 24, 12, 0, Math.PI * 2);
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 2;
    ctx.stroke();

    const imgData = ctx.getImageData(0, 0, 128, 48).data;
    let checksum = 0;
    for (let i = 0; i < imgData.length; i += 4) {
      checksum = ((checksum << 5) - checksum + imgData[i] + imgData[i + 1] + imgData[i + 2]) | 0;
    }
    return checksum === 0 ? 1 : checksum;
  } catch {
    return 0;
  }
}

function collectBrowserEnv(salt: string, p: string): BrowserEnv {
  const c = computeCanvasChecksum(salt, p);
  const sw = typeof screen !== "undefined" && screen.width ? screen.width : 1024;
  const sh = typeof screen !== "undefined" && screen.height ? screen.height : 768;
  const cd = typeof screen !== "undefined" && screen.colorDepth ? screen.colorDepth : 24;
  const dpr = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
  let tz = "Asia/Jakarta";
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
  } catch {}
  const tzo = new Date().getTimezoneOffset();
  const hc = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  const mtp = typeof navigator !== "undefined" && typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0;

  return {
    c,
    sw,
    sh,
    cd,
    dpr,
    tz,
    tzo,
    hc,
    mtp,
    w: typeof window !== "undefined",
    d: typeof document !== "undefined",
  };
}

function computeClientMathProof(salt: string, p: string, env: BrowserEnv): number {
  let acc = 0x5a17;
  const combined = `${salt}:${p}:${env.tz}:${env.tzo}:${env.cd}`;
  for (let i = 0; i < combined.length; i++) {
    const code = combined.charCodeAt(i);
    acc = ((acc << 5) - acc + code * (i + 1)) | 0;
    acc = (acc ^ (acc >>> 7)) | 0;
  }
  return acc;
}

async function computeClientBsig(cid: string, salt: string, p: string, env: BrowserEnv): Promise<string> {
  const m = computeClientMathProof(salt, p, env);
  const payload = `v2#${p}#${cid}#${salt}#${env.c}#${env.sw}x${env.sh}#${env.tz}#${env.tzo}#${env.hc}#${env.dpr}#${m}`;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return bytesToHex(new Uint8Array(buf));
}

async function postJson<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(HANDSHAKE_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  const data = (await response.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!response.ok || data.ok === false) {
    const error = new Error(data.error || `handshake HTTP ${response.status}`) as Error & {
      status?: number;
    };
    error.status = response.status;
    throw error;
  }
  return data;
}

function quickRisk(): Risk {
  const reasons: string[] = [];
  const ua = navigator.userAgent || "";
  const nav = navigator as Navigator & { webdriver?: boolean };
  const desktopChrome = /Chrome\//i.test(ua) && !/Mobile|Android|iPhone|iPad/i.test(ua);

  if (nav.webdriver === true) reasons.push("navigator.webdriver");
  if (/HeadlessChrome|Headless/i.test(ua)) reasons.push("headless user-agent");
  if (desktopChrome && !("chrome" in window)) reasons.push("chrome object missing");
  if (desktopChrome && navigator.plugins.length === 0) reasons.push("empty plugins");

  let score = 0;
  for (const reason of reasons) {
    if (reason === "navigator.webdriver" || reason === "headless user-agent") score += 10;
    else score += 2;
  }
  return { score: Math.min(score, 100), reasons };
}

async function handshakeOnce(signal?: AbortSignal): Promise<string> {
  const did = getDeviceId();
  const challenge = await postJson<{
    cid: string;
    salt: string;
    p: string;
    ts: number;
    rounds: number;
  }>({ did }, signal);

  const env = collectBrowserEnv(challenge.salt, challenge.p);
  const bsig = await computeClientBsig(challenge.cid, challenge.salt, challenge.p, env);

  const messageToSign = `${challenge.p}#${challenge.cid}#${did}#${challenge.ts}#${bsig}#${challenge.salt.slice(0, 8)}`;
  const proof = await hmacChain(
    challenge.salt,
    challenge.p,
    messageToSign,
    challenge.rounds,
    signal,
  );

  const ticket = await postJson<{ token: string; exp: number }>({
    cid: challenge.cid,
    did,
    ts: challenge.ts,
    proof,
    bsig,
    env,
    score: risk.score,
    reasons: risk.reasons,
  }, signal);

  return ticket.token;
}

export async function getSecurityToken(signal?: AbortSignal): Promise<string> {
  const quick = quickRisk();
  if (quick.score > risk.score) setClientRisk(quick.score, quick.reasons);

  try {
    return await handshakeOnce(signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    const status = (error as Error & { status?: number }).status;
    if (status !== 403 && status !== 429 && status !== undefined && status < 500) throw error;
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return handshakeOnce(signal);
  }
}

export function withSecurityToken(url: string, token: string): string {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}t=${encodeURIComponent(token)}`;
}
