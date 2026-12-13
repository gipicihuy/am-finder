import { guardRequest } from "@/lib/anti-scrape";
import { limitByIp, tooManyRequests } from "@/lib/rate-limit";
import {
  backfillFromCache,
  getRowsByRowids,
  getSegments,
  type JelajahPresetRow,
} from "@/lib/jelajah-store";
import { buildJelajahPage, parseJelajahCursor } from "@/lib/jelajah";
import { isTikTokUrlExpired } from "@/lib/video-util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LIMIT = 10;
const DEFAULT_LIMIT = 8;

function toItem(row: JelajahPresetRow) {
  const playUrl = row.play_url || "";
  return {
    videoId: row.video_id,
    url: row.url,
    handle: row.author || "",
    snippet: row.title || "",
    thumb: row.thumb,
    avatar: row.avatar,
    playUrl,
    expired: isTikTokUrlExpired(playUrl),
    presetCount: row.preset_count,
    presetType: row.preset_type || "5mb",
  };
}

/**
 * Feed Jelajah: halaman video preset dari penyimpanan permanen
 * (lib/jelajah-store.ts), diurutkan "yang baru dulu" oleh lib/jelajah.ts.
 * Tidak membaca cache pencarian, tidak parsing JSON per request.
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
  const cursor = parseJelajahCursor(url.searchParams.get("cursor"));
  const limitRaw = Number(url.searchParams.get("limit"));
  const limit = Math.min(
    Math.max(Number.isFinite(limitRaw) ? Math.floor(limitRaw) : DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );

  // Sekali per proses: kalau tabel masih kosong, isi dari cache pencarian lama.
  await backfillFromCache();

  const seg = getSegments();
  const total = seg.fresh.length + seg.old.length;
  const headers = {
    "Cache-Control": "no-store",
    "x-amf-jelajah-fresh": String(seg.fresh.length),
    "x-amf-jelajah-old": String(seg.old.length),
    "x-amf-jelajah-seg": seg.key,
  };

  if (!total) {
    return Response.json({ ok: true, items: [], nextCursor: null, total: 0 }, { headers });
  }

  const { rowids, nextCursor } = buildJelajahPage(seg, seed, cursor, limit);
  const rows = getRowsByRowids(rowids);
  const items = rowids.map((id) => rows.get(id)).filter((r): r is JelajahPresetRow => Boolean(r)).map(toItem);

  // Kreator sama jangan berurutan (best effort): tukar dengan item berikutnya.
  for (let k = 1; k < items.length; k++) {
    if (!items[k].handle || items[k].handle !== items[k - 1].handle) continue;
    for (let j = k + 1; j < items.length; j++) {
      if (items[j].handle !== items[k - 1].handle) {
        const tmp = items[k];
        items[k] = items[j];
        items[j] = tmp;
        break;
      }
    }
  }

  return Response.json({ ok: true, items, nextCursor, total }, { headers });
}
