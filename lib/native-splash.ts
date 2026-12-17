/** Status splash native APK. Tidak aktif di browser biasa maupun APK lama tanpa bridge ini. */
const SPLASH_GONE_EVENT = "amf-native-splash-gone";

type NativeSplashBridge = {
  isSplashVisible?: () => boolean;
};

function nativeBridge(): NativeSplashBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { AMFinderNative?: NativeSplashBridge }).AMFinderNative;
}

/** true hanya saat splash APK baru masih menutup layar (termasuk selama animasi fade-out). */
export function isNativeSplashBlocking(): boolean {
  const bridge = nativeBridge();
  if (!bridge || typeof bridge.isSplashVisible !== "function") return false;
  try {
    return bridge.isSplashVisible() === true;
  } catch {
    return false;
  }
}

export function onNativeSplashGone(handler: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(SPLASH_GONE_EVENT, handler);
  return () => window.removeEventListener(SPLASH_GONE_EVENT, handler);
}
