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
