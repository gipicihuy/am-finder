import { randomUUID } from "node:crypto";
import { guardRequest, poisonResponse } from "../../../lib/anti-scrape";
import { apiText } from "../../../lib/api-text";
import { isBlocked, recordBlockedHit } from "../../../lib/blocklist";
import { clientIp } from "../../../lib/ip";
import { getLocale } from "../../../lib/locale-server";
import { limitByIp, tooManyRequests } from "../../../lib/rate-limit";
import { parseZipEntries } from "../../../lib/am/zip-reader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const PRESET_CACHE_TTL_MS = 15 * 60_000;
const PRESET_CACHE_MAX = 20;
const UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

type ResolvedPresetData = {
  xml: string;
  assets: Record<string, { mime: string; dataUrl: string }>;
  sourceType: "5mb" | "xml";
};

const presetCache = new Map<string, { exp: number; data: ResolvedPresetData }>();
const presetInFlight = new Map<string, Promise<ResolvedPresetData>>();
const assetCache = new Map<string, { exp: number; mime: string; buf: Buffer }>();
const ASSET_CACHE_MAX = 80;

function setCachedAsset(mime: string, buf: Buffer): string {
  const now = Date.now();
  if (assetCache.size >= ASSET_CACHE_MAX) {
    for (const [k, v] of assetCache) {
      if (v.exp < now || assetCache.size >= ASSET_CACHE_MAX) {
        assetCache.delete(k);
        if (assetCache.size < ASSET_CACHE_MAX) break;
      }
    }
  }
  const id = randomUUID();
  assetCache.set(id, { exp: now + PRESET_CACHE_TTL_MS, mime, buf });
  return id;
}

function getCachedPreset(key: string): ResolvedPresetData | null {
  const entry = presetCache.get(key);
  if (!entry) return null;
  if (entry.exp < Date.now()) {
    presetCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCachedPreset(key: string, data: ResolvedPresetData) {
  if (presetCache.size >= PRESET_CACHE_MAX) {
    const firstKey = presetCache.keys().next().value;
    if (firstKey) presetCache.delete(firstKey);
  }
  presetCache.set(key, { exp: Date.now() + PRESET_CACHE_TTL_MS, data });
}

function isAllowedPresetHost(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith(".local")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchBufferWithLimit(url: string): Promise<{ buf: Buffer; finalUrl: string; contentType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: { "User-Agent": UA },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentLength = Number(res.headers.get("content-length") || 0);
    if (contentLength > MAX_DOWNLOAD_BYTES) {
      throw new Error("Preset file too large");
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength > MAX_DOWNLOAD_BYTES) {
      throw new Error("Preset file too large");
    }
    return {
      buf: Buffer.from(arr),
      finalUrl: res.url || url,
      contentType: res.headers.get("content-type") || "",
    };
  } finally {
    clearTimeout(timer);
  }
}

function mimeFromFilename(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a") || lower.endsWith(".aac")) return "audio/mp4";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".mp4") || lower.endsWith(".mov")) return "video/mp4";
  return "application/octet-stream";
}

function extractPackageFromZip(buf: Buffer): {
  xml: string;
  assets: Record<string, { mime: string; dataUrl: string }>;
} {
  const entries = parseZipEntries(buf);
  // Satu paket bisa berisi lebih dari satu .xml (mis. @dxmzprst punya 2 file
  // .xml + manifest.txt). Scene utama = yang paling kaya layer, bukan yang
  // kebetulan muncul pertama di ZIP.
  const xmlCandidates: Array<{ name: string; text: string; score: number }> = [];
  const assets: Record<string, { mime: string; dataUrl: string }> = {};

  for (const entry of entries) {
    const base = entry.name.split("/").pop() || entry.name;
    if (base.toLowerCase().endsWith(".xml")) {
      const text = entry.data.toString("utf8");
      if (text.includes("<scene")) {
        const layers = (text.match(/<(shape|text|embedScene|nullobj|audio)[\s>]/g) || []).length;
        xmlCandidates.push({ name: entry.name, text, score: layers * 1_000_000 + text.length });
      }
    }
  }
  if (!xmlCandidates.length) {
    throw new Error("No Alight Motion scene XML found inside archive");
  }

  xmlCandidates.sort((a, b) => b.score - a.score);
  const selectedXml = xmlCandidates[0].text;
  const rawAssets: Array<{ base: string; mime: string; data: Buffer }> = [];
  for (const entry of entries) {
    const base = entry.name.split("/").pop() || entry.name;
    if (base.toLowerCase().endsWith(".xml") || base === "manifest.txt") continue;
    const mime = mimeFromFilename(base);
    if (mime !== "application/octet-stream" && selectedXml.includes(base)) {
      rawAssets.push({ base, mime, data: entry.data });
    }
  }
  for (const item of rawAssets) {
    if (item.data.length <= 48 * 1024) {
      assets[item.base] = {
        mime: item.mime,
        dataUrl: `data:${item.mime};base64,${item.data.toString("base64")}`,
      };
    } else {
      const id = setCachedAsset(item.mime, item.data);
      assets[item.base] = {
        mime: item.mime,
        dataUrl: `/api/preset-data?assetId=${encodeURIComponent(id)}`,
      };
    }
  }
  return { xml: selectedXml, assets };
}

async function resolveAmShare(url: string) {
  let finalUrl = url;
  if (!/\/am\/share\/u\/[^/]+\/p\/[^/?#]+/.test(url)) {
    const head = await fetchBufferWithLimit(url);
    finalUrl = head.finalUrl;
  }
  const m = finalUrl.match(/\/am\/share\/u\/([^/]+)\/p\/([^/?#]+)/);
  if (!m) {
    throw new Error("Unsupported Alight Motion share link");
  }
  const [, uid, pid] = m;
  const zipUrl = `https://firebasestorage.googleapis.com/v0/b/alight-creative.appspot.com/o/share%2Fu%2F${encodeURIComponent(uid)}%2Fp%2F${encodeURIComponent(pid)}%2Fprojectfiles.zip?alt=media`;
  const { buf } = await fetchBufferWithLimit(zipUrl);
  return { ...extractPackageFromZip(buf), sourceType: "5mb" as const };
}

async function resolveXmlOrArchive(url: string) {
  let targetUrl = url;
  const driveMatch = url.match(/(?:drive\.google\.com\/file\/d\/|[?&]id=)([a-zA-Z0-9_-]{20,})/);
  if (driveMatch) {
    const fileId = driveMatch[1];
    targetUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    const first = await fetchBufferWithLimit(targetUrl);
    const headText = first.buf.subarray(0, 4096).toString("utf8");
    if (headText.includes("<scene")) {
      return { xml: first.buf.toString("utf8"), assets: {}, sourceType: "xml" as const };
    }
    if (first.buf[0] === 0x50 && first.buf[1] === 0x4b) {
      return { ...extractPackageFromZip(first.buf), sourceType: "xml" as const };
    }
    const uuidMatch = headText.match(/name="uuid"\s+value="([^"]+)"/i) ||
      first.buf.toString("utf8").match(/name="uuid"\s+value="([^"]+)"/i);
    if (uuidMatch) {
      const confirmUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t&uuid=${encodeURIComponent(uuidMatch[1])}`;
      const second = await fetchBufferWithLimit(confirmUrl);
      if (second.buf[0] === 0x50 && second.buf[1] === 0x4b) {
        return { ...extractPackageFromZip(second.buf), sourceType: "xml" as const };
      }
      const secondText = second.buf.toString("utf8");
      if (secondText.includes("<scene")) {
        return { xml: secondText, assets: {}, sourceType: "xml" as const };
      }
    }
    throw new Error("Google Drive file is not a valid Alight Motion XML or archive");
  }

  if (/mediafire\.com/i.test(url)) {
    const page = await fetchBufferWithLimit(url);
    const html = page.buf.toString("utf8");
    const dlMatch = html.match(/href="(https:\/\/download\d+\.mediafire\.com\/[^"]+)"/i);
    if (dlMatch) {
      targetUrl = dlMatch[1];
    }
  }

  const res = await fetchBufferWithLimit(targetUrl);
  if (res.buf[0] === 0x50 && res.buf[1] === 0x4b) {
    return { ...extractPackageFromZip(res.buf), sourceType: "xml" as const };
  }
  const text = res.buf.toString("utf8");
  if (text.includes("<scene")) {
    return { xml: text, assets: {}, sourceType: "xml" as const };
  }
  throw new Error("Downloaded file is not a valid Alight Motion preset");
}

export async function GET(request: Request) {
  const ip = clientIp(request.headers);
  if (isBlocked(ip)) {
    recordBlockedHit(ip);
    return Response.json(
      { ok: false, error: "forbidden" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const params = new URL(request.url).searchParams;
  const assetId = (params.get("assetId") || "").trim();
  if (assetId) {
    const entry = assetCache.get(assetId);
    if (!entry || entry.exp < Date.now()) {
      assetCache.delete(assetId);
      return new Response("Not found", { status: 404 });
    }
    const rangeHeader = request.headers.get("range");
    const total = entry.buf.length;
    if (rangeHeader) {
      const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
      if (m) {
        const start = Math.min(total - 1, Number(m[1]));
        const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
        const slice = entry.buf.subarray(start, end + 1);
        return new Response(new Uint8Array(slice), {
          status: 206,
          headers: {
            "Content-Type": entry.mime,
            "Content-Length": String(slice.length),
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, max-age=900",
          },
        });
      }
    }
    return new Response(new Uint8Array(entry.buf), {
      status: 200,
      headers: {
        "Content-Type": entry.mime,
        "Content-Length": String(total),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=900",
      },
    });
  }

  const locale = await getLocale();
  const guard = guardRequest(request);
  if (!guard.ok) {
    return Response.json(
      { ok: false, error: guard.error },
      { status: guard.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (guard.poison) return poisonResponse("find");

  if (!guard.isInternal) {
    const limit = limitByIp(request, "find");
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec, apiText(locale, "tooMany"));
  }

  const rawUrl = (params.get("url") || "").trim();
  const hintType = params.get("type") === "xml" ? "xml" : "5mb";

  if (!rawUrl || !isAllowedPresetHost(rawUrl)) {
    return Response.json({ ok: false, error: "Invalid preset URL" }, { status: 400 });
  }

  try {
    const cacheKey = `${hintType}:${rawUrl}`;
    let data = getCachedPreset(cacheKey);
    if (!data) {
      let pending = presetInFlight.get(cacheKey);
      if (!pending) {
        const isAmShare =
          /alight\.link|alight\.page\.link|alightcreative\.com\/am\/share/i.test(rawUrl) ||
          hintType === "5mb";
        pending = (isAmShare && /alight/i.test(rawUrl)
          ? resolveAmShare(rawUrl)
          : resolveXmlOrArchive(rawUrl)
        ).finally(() => {
          presetInFlight.delete(cacheKey);
        });
        presetInFlight.set(cacheKey, pending);
      }
      data = await pending;
      setCachedPreset(cacheKey, data);
    }

    return Response.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load preset";
    return Response.json({ ok: false, error: message }, { status: 422 });
  }
}
