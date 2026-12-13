import { getPresetIndex } from "./preset-cache";
import type { ExplorePresetItem } from "./types";

/**
 * Daftar preset untuk halaman Jelajahi.
 *
 * Dulu file cache di-parse utuh di sini. Sekarang pakai indeks bersama dari
 * lib/preset-cache.ts (memoized per mtime+size), jadi request berikutnya tidak
 * menyentuh JSON besar lagi. Urutan dan isinya sengaja dipertahankan persis.
 */
export async function getExplorePresets(limit = 36): Promise<ExplorePresetItem[]> {
  const index = await getPresetIndex();

  const items: ExplorePresetItem[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const authorCounts = new Map<string, number>();

  for (const entry of index.all) {
    if (!entry.found || entry.presetCount === 0) continue;
    if (seenIds.has(entry.videoId)) continue;

    const authorRaw = entry.author;
    const author = authorRaw.startsWith("@")
      ? authorRaw
      : authorRaw
        ? `@${authorRaw}`
        : "";

    // Batasi maksimal 2 video per author agar variasinya kaya
    const currentAuthorCount = authorCounts.get(author) || 0;
    if (currentAuthorCount >= 2) continue;

    const url =
      entry.url ||
      `https://www.tiktok.com/@${(authorRaw || "user").replace(/^@/, "")}/video/${entry.videoId}`;
    if (seenUrls.has(url)) continue;

    const thumb = entry.thumb;
    if (!thumb || !thumb.startsWith("http")) continue;

    const title = entry.title.length >= 3 ? entry.title : "Preset Alight Motion";

    seenIds.add(entry.videoId);
    seenUrls.add(url);
    authorCounts.set(author, currentAuthorCount + 1);

    items.push({
      id: entry.videoId,
      url,
      title: title.slice(0, 75),
      author,
      avatar: entry.avatar?.startsWith("http") ? entry.avatar : undefined,
      thumb,
      playUrl: `/api/video/${entry.videoId}`,
      platform: entry.isYoutube ? "YouTube" : "TikTok",
      presetType: entry.presetType,
      presetCount: entry.presetCount,
      views: entry.views,
      likes: entry.likes,
    });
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
