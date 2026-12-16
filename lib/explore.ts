import { getPresetIndex, type PresetEntry } from "./preset-cache";
import type { ExplorePresetItem } from "./types";

/**
 * Daftar preset untuk halaman Jelajahi.
 *
 * Dulu file cache di-parse utuh di sini. Sekarang pakai indeks bersama dari
 * lib/preset-cache.ts (memoized per mtime+size), jadi request berikutnya tidak
 * menyentuh JSON besar lagi. Urutan dan isinya sengaja dipertahankan persis.
 */
function toItem(entry: PresetEntry): ExplorePresetItem | null {
  if (!entry.found || entry.presetCount === 0) return null;

  const authorRaw = entry.author;
  const author = authorRaw.startsWith("@")
    ? authorRaw
    : authorRaw
      ? `@${authorRaw}`
      : "";

  const url =
    entry.url ||
    `https://www.tiktok.com/@${(authorRaw || "user").replace(/^@/, "")}/video/${entry.videoId}`;

  const thumb = entry.thumb;
  if (!thumb || !thumb.startsWith("http")) return null;

  const title = entry.title.length >= 3 ? entry.title : "Preset Alight Motion";

  return {
    id: entry.videoId,
    url,
    title: title.slice(0, 75),
    caption: entry.caption,
    author,
    avatar: entry.avatar?.startsWith("http") ? entry.avatar : undefined,
    thumb,
    playUrl: `/api/video/${entry.videoId}`,
    platform: entry.isYoutube ? "YouTube" : "TikTok",
    presetType: entry.presetType,
    presetCount: entry.presetCount,
    views: entry.views,
    likes: entry.likes,
  };
}

export async function getExplorePresets(limit = 36): Promise<ExplorePresetItem[]> {
  const index = await getPresetIndex();

  const items: ExplorePresetItem[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const authorCounts = new Map<string, number>();

  for (const entry of index.all) {
    if (seenIds.has(entry.videoId)) continue;

    const item = toItem(entry);
    if (!item) continue;

    // Batasi maksimal 2 video per author agar variasinya kaya
    const currentAuthorCount = authorCounts.get(item.author) || 0;
    if (currentAuthorCount >= 2) continue;
    if (seenUrls.has(item.url)) continue;

    seenIds.add(entry.videoId);
    seenUrls.add(item.url);
    authorCounts.set(item.author, currentAuthorCount + 1);
    items.push(item);
  }

  // Urutkan berdasarkan views terbanyak, lalu likes
  items.sort((a, b) => {
    const viewsA = a.views ?? 0;
    const viewsB = b.views ?? 0;
    if (viewsA !== viewsB) return viewsB - viewsA;
    return (b.likes ?? 0) - (a.likes ?? 0);
  });

  return items.slice(0, limit);
}

const SPREAD_COUNT = 4;
const SEEN_WEIGHT = 0.03;

export async function getRandomExplorePresets(
  limit = 36,
  exclude: readonly string[] = [],
  random: () => number = Math.random,
): Promise<ExplorePresetItem[]> {
  const index = await getPresetIndex();
  const skip = new Set(exclude);
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const pool: Array<{ item: ExplorePresetItem; key: number }> = [];

  for (const entry of index.all) {
    if (seenIds.has(entry.videoId)) continue;
    const item = toItem(entry);
    if (!item || seenUrls.has(item.url)) continue;
    seenIds.add(entry.videoId);
    seenUrls.add(item.url);

    let weight = 1 + Math.log10(1 + Math.max(0, item.views ?? 0));
    if (skip.has(item.id)) weight *= SEEN_WEIGHT;
    const u = 1 - random();
    pool.push({ item, key: Math.pow(u, 1 / weight) });
  }

  pool.sort((a, b) => b.key - a.key);

  const picked: ExplorePresetItem[] = [];
  const deferred: ExplorePresetItem[] = [];
  const authorCounts = new Map<string, number>();

  for (const { item } of pool) {
    if (picked.length >= limit) break;
    const cap = picked.length < SPREAD_COUNT ? 1 : 2;
    const count = authorCounts.get(item.author) || 0;
    if (item.author && count >= cap) {
      deferred.push(item);
      continue;
    }
    authorCounts.set(item.author, count + 1);
    picked.push(item);
  }

  for (const item of deferred) {
    if (picked.length >= limit) break;
    picked.push(item);
  }

  return picked;
}
