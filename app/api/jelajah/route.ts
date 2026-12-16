import { guardRequest } from "@/lib/anti-scrape";
import { limitByIp, tooManyRequests } from "@/lib/rate-limit";
import { getCacheParseCount, getPresetIndex } from "@/lib/preset-cache";
import { jelajahPage, parseCursor } from "@/lib/jelajah";
import { isTikTokUrlExpired } from "@/lib/video-util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LIMIT = 10;
const DEFAULT_LIMIT = 8;

/**
 * Feed Jelajah: halaman video preset terverifikasi dari cache lokal.
 * Urutan deterministik per seed (lihat lib/jelajah.ts), tanpa parse ulang
 * cache per request (lihat lib/preset-cache.ts).
 */
export async function GET(request: Request) {
  const guard = guardRequest(request);
  if (!guard.ok) {
    return Response.json({ ok: false, error: guard.error }, { status: guard.status });
  }
  if (!guard.isInternal) {
    const limit = limitByIp(request, "jelajah");
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec, "terlalu banyak permintaan");
  }

  const url = new URL(request.url);
  const seedRaw = Number(url.searchParams.get("seed"));
  const seed = Number.isFinite(seedRaw) ? Math.trunc(seedRaw) : 1;
  const cursor = parseCursor(url.searchParams.get("cursor"));
  const limitRaw = Number(url.searchParams.get("limit"));
  const limit = Math.min(
    Math.max(Number.isFinite(limitRaw) ? Math.floor(limitRaw) : DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );

  const index = await getPresetIndex();
  const pool = index.jelajah;
  const total = pool.length;
  const headers = {
    "Cache-Control": "no-store",
    "x-amf-cache": index.key,
    "x-amf-cache-parses": String(getCacheParseCount()),
  };

  if (!total) {
    return Response.json({ ok: true, items: [], nextCursor: null, total: 0 }, { headers });
  }

  const { indices, nextCursor } = jelajahPage(seed, cursor, limit, total);

  // Hindari kreator yang sama berurutan (best effort): tukar dengan posisi
  // berikutnya di halaman yang kreatornya beda. Indeks tetap unik.
  for (let k = 1; k < indices.length; k++) {
    const prev = pool[indices[k - 1]];
    if (!pool[indices[k]].author || pool[indices[k]].author !== prev.author) continue;
    for (let j = k + 1; j < indices.length; j++) {
      if (pool[indices[j]].author !== prev.author) {
        const tmp = indices[k];
        indices[k] = indices[j];
        indices[j] = tmp;
        break;
      }
    }
  }

  const items = indices.map((idx) => {
    const e = pool[idx];
    const playUrl = e.playUrlNoWm || e.playUrl || "";
    return {
      videoId: e.videoId,
      url: e.url,
      handle: e.author,
      snippet: e.caption,
      thumb: e.thumb,
      avatar: e.avatar,
      playUrl,
      expired: isTikTokUrlExpired(playUrl),
      presetCount: e.presetCount,
      presetType: e.presetType,
    };
  });

  return Response.json({ ok: true, items, nextCursor, total }, { headers });
}
