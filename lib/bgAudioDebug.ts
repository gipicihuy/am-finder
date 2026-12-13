/**
 * Alat diagnosa sementara untuk "Audio Latar Belakang" di APK.
 * Merekam kejadian video/halaman, lalu menampilkannya sebagai kotak kecil saat app dibuka lagi
 * (hanya bila switch menyala), supaya kelihatan siapa yang menghentikan suaranya.
 * Hapus file ini setelah masalahnya ketemu.
 */
import { isBgAudioOn, isNativeAppEnv } from "@/lib/bgAudio";

const MAX = 60;
const lines: string[] = [];
let started = false;
let hiddenAt = 0;

function stamp(): string {
  const d = new Date();
  return `${d.toTimeString().slice(0, 8)}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

function push(msg: string): void {
  lines.push(`${stamp()} ${msg}`);
  if (lines.length > MAX) lines.shift();
}

function mediaState(v: HTMLMediaElement): string {
  return `t=${v.currentTime.toFixed(1)} paused=${v.paused} muted=${v.muted} vol=${v.volume} rs=${v.readyState} ns=${v.networkState}`;
}

function showOverlay(): void {
  const old = document.getElementById("am-bg-debug");
  old?.remove();
  const box = document.createElement("pre");
  box.id = "am-bg-debug";
  const bridge = (window as unknown as { AMFinderNative?: { getVersionCode?: () => number; setBackgroundAudio?: unknown } }).AMFinderNative;
  const head = `APK vc=${bridge?.getVersionCode?.() ?? "?"} setBgAudio=${typeof bridge?.setBackgroundAudio} bgOn=${isBgAudioOn()}`;
  box.textContent = [head, ...lines.slice(-16)].join("\n");
  Object.assign(box.style, {
    position: "fixed",
    left: "6px",
    right: "6px",
    top: "calc(env(safe-area-inset-top, 0px) + 6px)",
    zIndex: "99999",
    margin: "0",
    padding: "8px",
    maxHeight: "55vh",
    overflow: "auto",
    background: "rgba(0,0,0,0.88)",
    color: "#7CFC9A",
    font: "10px/1.35 monospace",
    whiteSpace: "pre-wrap",
    borderRadius: "8px",
  } as Partial<CSSStyleDeclaration>);
  box.addEventListener("click", () => box.remove());
  document.body.appendChild(box);
  window.setTimeout(() => box.remove(), 30000);
}

export function startBgDebug(): void {
  if (started || typeof window === "undefined" || !isNativeAppEnv()) return;
  started = true;

  const origPause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
    if (isBgAudioOn()) push(`JS pause() ${document.hidden ? "[hidden]" : "[visible]"} ${mediaState(this)}`);
    return origPause.call(this);
  };

  const evs = ["pause", "play", "ended", "stalled", "waiting", "suspend", "error", "emptied", "abort", "volumechange"];
  for (const ev of evs) {
    document.addEventListener(
      ev,
      (e) => {
        const t = e.target;
        if (!(t instanceof HTMLMediaElement) || !isBgAudioOn()) return;
        if (!document.hidden && ev !== "pause" && ev !== "error") return;
        push(`video:${ev} ${document.hidden ? "[hidden]" : "[visible]"} ${mediaState(t)}`);
      },
      true,
    );
  }

  document.addEventListener("visibilitychange", () => {
    if (!isBgAudioOn()) return;
    if (document.hidden) {
      hiddenAt = Date.now();
      const v = document.querySelector("video");
      push(`HIDDEN ${v ? mediaState(v) : "tanpa video"}`);
      window.setTimeout(() => {
        if (!document.hidden) return;
        const v2 = document.querySelector("video");
        push(`+3s masih hidden ${v2 ? mediaState(v2) : ""}`);
      }, 3000);
    } else {
      const v = document.querySelector("video");
      push(`VISIBLE setelah ${((Date.now() - hiddenAt) / 1000).toFixed(1)}s ${v ? mediaState(v) : ""}`);
      showOverlay();
    }
  });
  for (const ev of ["pagehide", "freeze", "resume"]) {
    window.addEventListener(ev, () => isBgAudioOn() && push(`window:${ev}`));
    document.addEventListener(ev, () => isBgAudioOn() && push(`document:${ev}`));
  }
}
