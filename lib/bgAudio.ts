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
  if (typeof window === "undefined") return false;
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
let lastMetaKey = "";

export interface MirrorMediaMeta {
  title?: string;
  artist?: string;
  artwork?: string;
}

function ensureMirror(): HTMLAudioElement {
  if (mirror) return mirror;
  const a = new Audio();
  a.preload = "auto";
  a.loop = true;
  mirror = a;
  try {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: "AM Preset Finder" });
      navigator.mediaSession.setActionHandler("pause", () => a.pause());
      navigator.mediaSession.setActionHandler("play", () => void a.play());
    }
  } catch {
    /* Media Session tidak didukung */
  }
  return a;
}

/** Panggil saat user mengaktifkan switch agar browser mobile memberi izin autoplay pada <audio>. */
export function unlockMirror(): void {
  if (typeof document === "undefined" || nativeKeepsPageVisible()) return;
  const a = ensureMirror();
  if (!a.src) {
    a.muted = true;
    void a.play().then(() => {
      a.pause();
      a.muted = false;
    }).catch(() => {
      a.muted = false;
    });
  }
}

/**
 * Dipanggil berkala saat tab terlihat. `active` = ada video yang memang sedang harus berbunyi
 * (tidak dijeda user, suara tidak dimatikan). Mengembalikan true bila suara sedang dipegang <audio>.
 */
export function tickMirror(
  video: HTMLVideoElement | null | undefined,
  active: boolean,
  soundOff = false,
  meta?: MirrorMediaMeta,
): boolean {
  if (typeof document === "undefined") return false;
  if (nativeKeepsPageVisible()) {
    stopMirror(video, soundOff);
    return false;
  }
  if (document.hidden) return mirror !== null && !mirror.paused;
  if (!video || !active || !isBgAudioOn()) {
    stopMirror(video, soundOff);
    return false;
  }
  const src = video.currentSrc || video.src;
  if (!src) return false;
  const a = ensureMirror();
  a.muted = false;
  if (meta) {
    const metaKey = `${meta.title || ""}|${meta.artist || ""}|${meta.artwork || ""}`;
    if (metaKey !== lastMetaKey) {
      lastMetaKey = metaKey;
      try {
        if ("mediaSession" in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: meta.title || "AM Preset Finder",
            artist: meta.artist || "AM Preset Finder",
            artwork: meta.artwork ? [{ src: meta.artwork }] : undefined,
          });
        }
      } catch {
        /* Media Session tidak didukung */
      }
    }
  }
  if (mirrorSrc !== src) {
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
  if (a.readyState >= 1 && Math.abs(a.currentTime - video.currentTime) > 0.35) {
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
  if (!mirror || !video) return;
  const t = mirror.currentTime;
  if (Number.isFinite(t) && t > 0 && (video.currentSrc || video.src) === mirrorSrc) {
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
    if (video && !keepMuted) video.muted = false;
  }
}
