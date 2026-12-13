/** Pengaturan "Audio Latar Belakang": video/audio tetap berbunyi saat app dikecilkan atau layar mati. */
const KEY = "am-bg-audio";

type NativeBridge = { setBackgroundAudio?: (on: boolean) => void };

function nativeBridge(): NativeBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { AMFinderNative?: NativeBridge }).AMFinderNative;
}

/** Audio Latar Belakang hanya didukung di APK native; di web selalu dianggap mati. */
export function isNativeAppEnv(): boolean {
  return nativeBridge() !== undefined;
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

/* ---- Fallback browser: Chrome/Safari HP menjeda <video> saat tab disembunyikan, tapi <audio> boleh jalan. ---- */

let bgAudioEl: HTMLAudioElement | null = null;

/** App/APK native sudah menjaga WebView tetap hidup, jadi tidak perlu serah-terima ke <audio>. */
function isNativeApp(): boolean {
  return nativeBridge() !== undefined;
}

let prepared: { el: HTMLAudioElement; src: string } | null = null;

function discardPrepared(): void {
  if (!prepared) return;
  prepared.el.removeAttribute("src");
  prepared.el.load();
  prepared = null;
}

/**
 * Siapkan <audio> untuk video aktif selagi tab masih terlihat. Chrome HP sering menolak
 * (atau tidak sempat) memuat dan memutar audio baru setelah tab disembunyikan, jadi
 * elemennya harus sudah termuat sebelum itu.
 */
export function prepareAudio(video: HTMLVideoElement | null | undefined): void {
  if (!video || isNativeApp() || !isBgAudioOn()) {
    discardPrepared();
    return;
  }
  const src = video.currentSrc || video.src;
  if (!src) return;
  if (prepared?.src === src) return;
  discardPrepared();
  const el = new Audio();
  el.preload = "auto";
  el.loop = true;
  el.src = src;
  el.load();
  prepared = { el, src };
}

/** Tab disembunyikan: lanjutkan suara video lewat <audio> dari sumber & posisi yang sama. */
export function handoffToAudio(video: HTMLVideoElement | null | undefined): void {
  if (!video || isNativeApp() || !isBgAudioOn()) return;
  const src = video.currentSrc || video.src;
  if (!src) return;
  stopAudioHandoff();
  let audio: HTMLAudioElement;
  if (prepared && prepared.src === src) {
    audio = prepared.el;
    prepared = null;
  } else {
    discardPrepared();
    audio = new Audio();
    audio.preload = "auto";
    audio.loop = true;
    audio.src = src;
  }
  const start = video.currentTime;
  const go = () => {
    try {
      audio.currentTime = start;
    } catch {
      /* posisi belum bisa diset, mulai dari awal */
    }
    void audio.play().then(
      () => video.pause(),
      () => {
        /* diblokir browser: biarkan video apa adanya */
      },
    );
  };
  // Panggil play() langsung di handler (bukan menunggu event) selagi izin pemutaran masih sah.
  go();
  if (audio.readyState < 1) audio.addEventListener("loadedmetadata", go, { once: true });
  bgAudioEl = audio;
  try {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: "AM Finder" });
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("play", () => void audio.play());
    }
  } catch {
    /* Media Session tidak didukung */
  }
}

/** Kembali ke tab: hentikan <audio>, video lanjut dari posisi terakhir. Mengembalikan true bila ada serah-terima. */
export function handoffBackToVideo(video: HTMLVideoElement | null | undefined): boolean {
  if (!bgAudioEl) return false;
  const t = bgAudioEl.currentTime;
  stopAudioHandoff();
  if (video && Number.isFinite(t)) {
    try {
      video.currentTime = t;
    } catch {
      /* abaikan */
    }
  }
  return true;
}

export function stopAudioHandoff(): void {
  discardPrepared();
  if (!bgAudioEl) return;
  bgAudioEl.pause();
  bgAudioEl.removeAttribute("src");
  bgAudioEl.load();
  bgAudioEl = null;
}
