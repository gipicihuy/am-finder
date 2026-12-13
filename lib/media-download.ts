import type { UiTexts } from "@/lib/ui";
import { cleanSoundTitle, soundFileName } from "@/lib/audio";

export type MediaKind = "video" | "audio";
export type MediaDownloadResult = { ok: true; started?: boolean } | { ok: false; message: string };

type NativeBridge = { downloadMedia?: (url: string, name: string, mime: string, kind: string) => unknown };

function bridge(): NativeBridge | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { AMFinderNative?: NativeBridge }).AMFinderNative as NativeBridge | undefined) ?? null;
}

function isAndroidApp(): boolean {
  if (bridge()) return true;
  return typeof navigator !== "undefined" && /AMFinderApp\//i.test(navigator.userAgent);
}

function hasNativeDownload(): boolean {
  if (typeof bridge()?.downloadMedia === "function") return true;
  return typeof navigator !== "undefined" && /AMFinderDL\/1/i.test(navigator.userAgent);
}

function filenameFromDisposition(value: string | null): string | null {
  if (!value) return null;
  const utf8 = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ""));
    } catch {
      /* pakai fallback di bawah */
    }
  }
  const quoted = value.match(/filename\s*=\s*"([^"]+)"/i);
  if (quoted) return quoted[1];
  const plain = value.match(/filename\s*=\s*([^;]+)/i);
  return plain ? plain[1].trim() : null;
}

async function errorMessage(res: Response, kind: MediaKind, ui: UiTexts): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string" && body.error.trim()) {
      return body.error.trim();
    }
  } catch {
    /* respons bukan JSON */
  }
  if (res.status === 429) return ui.result.audioTooMany;
  if (res.status === 413) return ui.result.audioTooLarge;
  return kind === "audio" ? ui.result.audioFailed : ui.result.videoFailed;
}

/**
 * Unduh video MP4 atau audio MP3 dari rute /api/video dan /api/audio yang sudah ada.
 * Urutan sama dengan ResultView: JS bridge APK, APK lama (DownloadListener), lalu browser (blob).
 */
export async function downloadMedia(
  kind: MediaKind,
  videoId: string,
  title: string,
  ui: UiTexts,
): Promise<MediaDownloadResult> {
  const failText = kind === "audio" ? ui.result.audioFailed : ui.result.videoFailed;
  const path = kind === "audio" ? `/api/audio/${encodeURIComponent(videoId)}` : `/api/video/${encodeURIComponent(videoId)}`;
  const ext = kind === "audio" ? "mp3" : "mp4";
  const mime = kind === "audio" ? "audio/mpeg" : "video/mp4";
  const base = cleanSoundTitle(title || `${kind}-${videoId}`, 80)
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\.{2,}/g, "_")
    .replace(/[^a-zA-Z0-9\s-_()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);
  const safeName = `${base || `${kind}-${videoId}`}.${ext}`;

  const native = bridge();
  if (native && typeof native.downloadMedia === "function") {
    try {
      const id = native.downloadMedia(`${window.location.origin}${path}?dl=1`, safeName, mime, kind);
      return id ? { ok: true, started: true } : { ok: false, message: failText };
    } catch {
      return { ok: false, message: failText };
    }
  }

  if (isAndroidApp() && hasNativeDownload()) {
    window.location.assign(`${path}?dl=1`);
    return { ok: true, started: true };
  }

  try {
    const res = await fetch(kind === "audio" ? path : `${path}?dl=1`, { cache: "no-store" });
    if (!res.ok) return { ok: false, message: await errorMessage(res, kind, ui) };
    const blob = await res.blob();
    if (!blob.size) return { ok: false, message: kind === "audio" ? ui.result.audioEmpty : failText };
    const type = res.headers.get("content-type") || blob.type || mime;
    const name =
      filenameFromDisposition(res.headers.get("content-disposition")) ||
      (kind === "audio" ? soundFileName(title, videoId, type) : `${base || videoId}.mp4`);
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
    return { ok: true };
  } catch {
    return { ok: false, message: failText };
  }
}
