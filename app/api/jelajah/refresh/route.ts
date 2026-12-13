import { guardRequest } from "@/lib/anti-scrape";
import { limitByIp, tooManyRequests } from "@/lib/rate-limit";
import { updateCachedPlayUrl } from "@/lib/preset-cache";
import { noteDailyQuota, quotaBlockedMinutes } from "@/lib/tikwm-quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type InFlight = Map<string, Promise<{ ok: boolean; playUrl?: string; reason?: string }>>;
const g = globalThis as typeof globalThis & { __amfJelajahRefresh?: InFlight };
if (!g.__amfJelajahRefresh) g.__amfJelajahRefresh = new Map();

async function fetchFreshPlayUrl(id: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`https://tikwm.com/api/?url=https://www.tiktok.com/@/video/${id}`, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        Referer: "https://tikwm.com/",
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    if (json?.msg && noteDailyQuota(json.msg)) return null;
    if (json?.code !== 0) return null;
    const play: unknown = json.data?.play || json.data?.wmplay;
    if (typeof play !== "string" || !play) return null;
    return play.startsWith("//")
      ? `https:${play}`
      : play.startsWith("/")
        ? `https://www.tikwm.com${play}`
        : play;
  } catch {
    return null;
  }
}

/**
 * Minta refresh URL putar satu video Jelajah (dipanggil hanya saat URL di
 * cache kedaluwarsa atau gagal diputar). Satu refresh per id pada satu waktu,
 * dan berhenti total saat kuota harian tikwm sedang dijeda.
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
    return Response.json({ ok: false, error: "id tidak valid" }, { status: 400 });
  }

  const blocked = quotaBlockedMinutes();
  if (blocked > 0) {
    return Response.json(
      { ok: false, reason: "quota", retryAfterMin: blocked },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  const inflight = g.__amfJelajahRefresh!;
  let task = inflight.get(id);
  if (!task) {
    task = (async () => {
      const playUrl = await fetchFreshPlayUrl(id);
      if (!playUrl) return { ok: false, reason: "gagal" };
      await updateCachedPlayUrl(id, playUrl);
      return { ok: true, playUrl };
    })().finally(() => inflight.delete(id));
    inflight.set(id, task);
  }

  const result = await task;
  return Response.json(result, {
    status: result.ok ? 200 : 502,
    headers: { "Cache-Control": "no-store" },
  });
}
