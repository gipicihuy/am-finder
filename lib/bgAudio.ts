/** Pengaturan "Audio Latar Belakang": video/audio tetap berbunyi saat app dikecilkan atau layar mati. */
const KEY = "am-bg-audio";

type NativeBridge = { setBackgroundAudio?: (on: boolean) => void };

function nativeBridge(): NativeBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { AMFinderNative?: NativeBridge }).AMFinderNative;
}

export function isBgAudioOn(): boolean {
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

/** Tab disembunyikan: lanjutkan suara video lewat <audio> dari sumber & posisi yang sama. */
export function handoffToAudio(video: HTMLVideoElement | null | undefined): void {
  if (!video || isNativeApp() || !isBgAudioOn()) return;
  const src = video.currentSrc || video.src;
  if (!src) return;
  stopAudioHandoff();
  const audio = new Audio();
  audio.preload = "auto";
  audio.loop = true;
  audio.src = src;
  const start = video.currentTime;
  const begin = () => {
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
  if (audio.readyState >= 1) begin();
  else audio.addEventListener("loadedmetadata", begin, { once: true });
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
  if (!bgAudioEl) return;
  bgAudioEl.pause();
  bgAudioEl.removeAttribute("src");
  bgAudioEl.load();
  bgAudioEl = null;
}
