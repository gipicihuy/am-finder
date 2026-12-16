import { guardRequest } from "@/lib/anti-scrape";
import { limitByIp, tooManyRequests } from "@/lib/rate-limit";
import { getCacheParseCount, getPresetIndex } from "@/lib/preset-cache";
import { isTikTokUrlExpired } from "@/lib/video-util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lookup satu video Jelajah berdasarkan videoId langsung dari cache/index
 * (O(1) via byVideoId), tanpa memindai halaman feed atau scraping ke TikTok.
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

  const id = (new URL(request.url).searchParams.get("id") || "").trim();
  if (!/^\d{15,20}$/.test(id)) {
    return Response.json({ ok: false, reason: "invalid", error: "id tidak valid" }, { status: 400 });
  }

  const index = await getPresetIndex();
  const e = index.byVideoId.get(id);
  const headers = {
    "Cache-Control": "no-store",
    "x-amf-cache": index.key,
    "x-amf-cache-parses": String(getCacheParseCount()),
  };

  if (!e || e.isYoutube || !e.found || e.presetCount <= 0) {
    return Response.json({ ok: false, reason: "not_found", error: "video tidak ditemukan" }, { status: 404, headers });
  }

  const playUrl = e.playUrlNoWm || e.playUrl || "";
  return Response.json(
    {
      ok: true,
      item: {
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
      },
    },
    { headers },
  );
}
