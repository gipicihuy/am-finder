import { guardRequest } from "@/lib/anti-scrape";
import { limitByIp, tooManyRequests } from "@/lib/rate-limit";
import { getPresetByVideoId, markDead, updatePlayUrl } from "@/lib/jelajah-store";
import { noteDailyQuota, quotaBlockedMinutes } from "@/lib/tikwm-quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type InFlight = Map<string, Promise<{ ok: boolean; playUrl?: string; reason?: string }>>;
const g = globalThis as typeof globalThis & { __amfJelajahRefresh?: InFlight };
if (!g.__amfJelajahRefresh) g.__amfJelajahRefresh = new Map();

type FreshResult = { playUrl?: string; dead?: boolean };

async function fetchFreshPlayUrl(id: string): Promise<FreshResult> {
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
    if (res.status === 404) return { dead: true };
    if (!res.ok) return {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json()) as any;
    const msg = String(json?.msg || "");
    if (msg && noteDailyQuota(msg)) return {};
    if (json?.code !== 0) {
      // Video dihapus/privat: tikwm tidak bisa mem-parse URL-nya lagi.
      if (/not found|failed|invalid|deleted|url parsing/i.test(msg)) return { dead: true };
      return {};
    }
    const play: unknown = json.data?.play || json.data?.wmplay;
    if (typeof play !== "string" || !play) return {};
    return {
      playUrl: play.startsWith("//")
        ? `https:${play}`
        : play.startsWith("/")
          ? `https://www.tikwm.com${play}`
          : play,
    };
  } catch {
    return {};
  }
}

/**
 * Minta refresh URL putar satu video Jelajah (hanya saat URL di store
 * kedaluwarsa atau gagal diputar). Satu refresh per id pada satu waktu,
 * berhenti total saat kuota harian tikwm sedang dijeda. Video yang terbukti
 * hilang ditandai dead, barisnya tidak dihapus.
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

  const row = getPresetByVideoId(id);
  if (!row) {
    return Response.json({ ok: false, reason: "tidak ada" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (row.dead) {
    return Response.json({ ok: false, reason: "dead" }, { status: 410, headers: { "Cache-Control": "no-store" } });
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
      const fresh = await fetchFreshPlayUrl(id);
      if (fresh.dead) {
        markDead(id);
        return { ok: false, reason: "dead" };
      }
      if (!fresh.playUrl) return { ok: false, reason: "gagal" };
      updatePlayUrl(id, fresh.playUrl);
      return { ok: true, playUrl: fresh.playUrl };
    })().finally(() => inflight.delete(id));
    inflight.set(id, task);
  }

  const result = await task;
  return Response.json(result, {
    status: result.ok ? 200 : result.reason === "dead" ? 410 : 502,
    headers: { "Cache-Control": "no-store" },
  });
}
