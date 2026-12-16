/** Pengaturan "Audio Latar Belakang": video/audio tetap berbunyi saat app dikecilkan atau layar mati. */
const KEY = "am-bg-audio";

type NativeBridge = { setBackgroundAudio?: (on: boolean) => void; keepsPageVisible?: () => boolean };

function nativeBridge(): NativeBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { AMFinderNative?: NativeBridge }).AMFinderNative;
}

/** Audio Latar Belakang hanya didukung di APK native; di web selalu dianggap mati. */
export function isNativeAppEnv(): boolean {
  return nativeBridge() !== undefined;
}

export function nativeKeepsPageVisible(): boolean {
  try {
    return nativeBridge()?.keepsPageVisible?.() === true;
  } catch {
    return false;
  }
}

export function isBgAudioOn(): boolean {
  if (!isNativeAppEnv()) return false;
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Simpan pilihan dan beri tahu APK supaya WebView tidak ikut dijeda saat Activity masuk latar belakang. */
export function setBgAudio(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* penyimpanan tidak tersedia */
  }
  syncBgAudioToNative();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("am-bg-audio-change"));
}

export function syncBgAudioToNative(): void {
  try {
    nativeBridge()?.setBackgroundAudio?.(isBgAudioOn());
  } catch {
    /* APK lama tanpa method ini */
  }
}

/* ---- Audio pendamping: <video> dijeda otomatis (juga di WebView APK) saat halaman disembunyikan, <audio> yang SUDAH berbunyi tidak. ----
 * Jadi saat switch menyala, suara video dipindah ke elemen <audio> yang berjalan serempak sejak awal
 * (videonya dibisukan). Begitu tab disembunyikan, audio sudah berbunyi dan tidak perlu memulai apa pun.
 */

let mirror: HTMLAudioElement | null = null;
let mirrorSrc = "";
let mirrorOwner: { video: HTMLVideoElement; muted: boolean } | null = null;

export function mirrorOwnsSound(video: HTMLVideoElement): boolean {
  return mirrorOwner?.video === video;
}

function ensureMirror(): HTMLAudioElement {
  if (mirror) return mirror;
  const a = new Audio();
  a.preload = "auto";
  a.loop = true;
  mirror = a;
  try {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: "AM Finder" });
      navigator.mediaSession.setActionHandler("pause", () => a.pause());
      navigator.mediaSession.setActionHandler("play", () => void a.play());
    }
  } catch {
    /* Media Session tidak didukung */
  }
  return a;
}

/**
 * Dipanggil berkala saat tab terlihat. `active` = ada video yang memang sedang harus berbunyi
 * (tidak dijeda user, suara tidak dimatikan). Mengembalikan true bila suara sedang dipegang <audio>.
 */
export function tickMirror(video: HTMLVideoElement | null | undefined, active: boolean, soundOff = false): boolean {
  if (typeof document === "undefined") return false;
  if (nativeKeepsPageVisible()) {
    stopMirror(video, soundOff);
    return false;
  }
  if (!video || !active || !isBgAudioOn()) {
    stopMirror(video, soundOff);
    return false;
  }
  if (document.hidden) return mirrorOwnsSound(video) && mirror !== null && !mirror.paused;
  const src = video.currentSrc || video.src;
  if (!src) return false;
  if (mirrorOwner?.video !== video || mirrorSrc !== src) stopMirror();
  const a = ensureMirror();
  if (!mirrorOwner) {
    mirrorOwner = { video, muted: video.muted };
    mirrorSrc = src;
    a.src = src;
    try {
      a.currentTime = video.currentTime;
    } catch {
      /* belum siap */
    }
  }
  video.muted = true;
  if (video.paused) {
    if (!a.paused) a.pause();
    return false;
  }
  const duration = video.duration;
  const drift = Math.abs(a.currentTime - video.currentTime);
  // Both media elements loop independently. Near the seam their raw times can differ
  // by almost a full clip while their playback positions are still close.
  const loopDrift = video.loop && Number.isFinite(duration) && duration > 0
    ? Math.min(drift % duration, duration - (drift % duration))
    : drift;
  if (a.readyState >= 1 && !a.seeking && !video.seeking && loopDrift > 0.35) {
    try {
      a.currentTime = video.currentTime;
    } catch {
      /* abaikan */
    }
  }
  if (a.paused) void a.play().catch(() => {});
  return true;
}

/** Tab terlihat lagi: videonya yang menyusul posisi audio (yang tetap jalan selama di latar belakang). */
export function syncVideoToMirror(video: HTMLVideoElement | null | undefined): void {
  if (!mirror || !video || !mirrorOwnsSound(video)) return;
  const t = mirror.currentTime;
  if (!mirror.paused && Number.isFinite(t) && (video.currentSrc || video.src) === mirrorSrc) {
    try {
      video.currentTime = t;
    } catch {
      /* abaikan */
    }
  }
}

/** Matikan <audio> pendamping dan kembalikan suara ke videonya (kecuali user memang membisukannya). */
export function stopMirror(video?: HTMLVideoElement | null, keepMuted = false): void {
  if (mirror) {
    mirror.pause();
    mirror.removeAttribute("src");
    mirror.load();
    mirror = null;
    mirrorSrc = "";
  }
  if (mirrorOwner) {
    const owner = mirrorOwner;
    mirrorOwner = null;
    owner.video.muted = owner.video === video && keepMuted ? true : owner.muted;
  }
}
