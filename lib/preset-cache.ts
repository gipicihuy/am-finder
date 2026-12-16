import { readFile, stat, writeFile, rename } from "node:fs/promises";
import path from "node:path";

/**
 * Satu loader bersama untuk lib/amfinder.cache.json.
 *
 * File ini ditulis bulat-bulat oleh scraper (rename atomik), jadi versinya
 * cukup dideteksi dari mtime + size. Hasil parse dibangun sekali menjadi
 * indeks ringkas (bukan objek JSON utuh) dan dipakai semua konsumen:
 * /api/jelajah, lib/explore.ts, /api/video/[id], lib/amfinder-cache.ts.
 *
 * Jangan pernah JSON.parse file ini per request - 400 entri sekarang,
 * dan bisa ribuan entri nanti. Pakai getPresetIndex().
 */

export type PresetEntry = {
  videoId: string;
  /** author mentah, biasanya sudah berawalan @ */
  author: string;
  url: string;
  thumb?: string;
  avatar?: string;
  title: string;
  caption?: string;
  playUrl?: string;
  playUrlNoWm?: string;
  presetCount: number;
  presetType: string;
  views: number | null;
  likes: number | null;
  found: boolean;
  isYoutube: boolean;
  t: number;
  ttl: number;
};

export type PresetIndex = {
  key: string;
  /** Semua entri, urut seperti di file (dipakai explore untuk perilaku lama). */
  all: PresetEntry[];
  /** Entri ber-preset dengan thumb dan URL putar TikTok, unik per videoId. */
  jelajah: PresetEntry[];
  /** videoId -> entri pertama (termasuk id YouTube). */
  byVideoId: Map<string, PresetEntry>;
};

type RawEntry = {
  t?: number;
  ttl?: number;
  v?: {
    found?: boolean;
    videoId?: unknown;
    videoUrl?: unknown;
    author?: unknown;
    presetLinks?: Array<{ type?: unknown; title?: unknown; thumb?: unknown; thumbs?: unknown }>;
    video?: {
      title?: unknown;
      description?: unknown;
      cover?: unknown;
      playUrl?: unknown;
      playUrlNoWm?: unknown;
      stats?: { views?: unknown; likes?: unknown };
    } | null;
    authorDetail?: { nickname?: unknown; uniqueId?: unknown; avatar?: unknown } | null;
  } | null;
};

type CacheState = {
  key: string;
  index: PresetIndex;
  parses: number;
};

const globalKey = "__amfPresetIndex";
const g = globalThis as typeof globalThis & {
  [globalKey]?: { state: CacheState | null; pending: Promise<PresetIndex> | null };
};
if (!g[globalKey]) g[globalKey] = { state: null, pending: null };

export function presetCacheFile(): string {
  return process.env.AMFINDER_CACHE_FILE || path.join(process.cwd(), "lib", "amfinder.cache.json");
}

/** Jumlah JSON.parse file cache sejak proses hidup (untuk uji performa). */
export function getCacheParseCount(): number {
  return g[globalKey]?.state?.parses ?? 0;
}

export function getPresetIndexKey(): string {
  return g[globalKey]?.state?.key ?? "";
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.length > 0 ? v : undefined;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function videoIdFromKey(key: string): string | null {
  // contoh: video:v14:7712345678901234567:all / video:v14:yt:dQw4w9WgXcQ
  const m = key.match(/:([^:]+)(?::all)?$/);
  return m ? m[1] : null;
}

function buildIndex(key: string, data: Record<string, RawEntry>): PresetIndex {
  const all: PresetEntry[] = [];
  const byVideoId = new Map<string, PresetEntry>();

  for (const [cacheKey, entry] of Object.entries(data)) {
    const v = entry?.v;
    if (!v || typeof v !== "object") continue;

    const url = str(v.videoUrl) || "";
    const videoId = str(v.videoId) || videoIdFromKey(cacheKey) || "";
    if (!videoId) continue;
    const author =
      str(v.author) || str(v.authorDetail?.nickname) || str(v.authorDetail?.uniqueId) || "";

    const firstPreset = v.presetLinks?.[0];
    const presetThumb =
      str(firstPreset?.thumb) ||
      (Array.isArray(firstPreset?.thumbs) ? str(firstPreset.thumbs[0]) : undefined);

    const item: PresetEntry = {
      videoId,
      author,
      url,
      thumb: str(v.video?.cover) || presetThumb,
      avatar: str(v.authorDetail?.avatar),
      title: (
        str(v.presetLinks?.[0]?.title) ||
        str(v.video?.title) ||
        str(v.video?.description) ||
        ""
      )
        .trim()
        .replace(/\s+/g, " "),
      caption: str(v.video?.description)?.trim() || str(v.video?.title)?.trim() || undefined,
      playUrl: str(v.video?.playUrl),
      playUrlNoWm: str(v.video?.playUrlNoWm),
      presetCount: Array.isArray(v.presetLinks) ? v.presetLinks.length : 0,
      presetType: str(v.presetLinks?.[0]?.type) || "5mb",
      views: num(v.video?.stats?.views),
      likes: num(v.video?.stats?.likes),
      found: v.found === true,
      isYoutube: /youtube\.com|youtu\.be/.test(url),
      t: typeof entry.t === "number" ? entry.t : 0,
      ttl: typeof entry.ttl === "number" ? entry.ttl : 3600,
    };

    all.push(item);
    if (!byVideoId.has(videoId)) byVideoId.set(videoId, item);
  }

  // Pool Jelajah: hanya TikTok (feed memutar <video>), sudah terverifikasi
  // punya preset, dan punya thumb + URL putar.
  const jelajah: PresetEntry[] = [];
  const seen = new Set<string>();
  for (const item of all) {
    if (!item.found || item.presetCount === 0) continue;
    if (item.isYoutube) continue;
    if (!item.thumb || !item.thumb.startsWith("http")) continue;
    if (!item.playUrl && !item.playUrlNoWm) continue;
    if (seen.has(item.videoId)) continue;
    seen.add(item.videoId);
    jelajah.push(item);
  }

  // TikTok numeric video IDs encode creation time in their high bits.
  // Sort once when the cache index is rebuilt, with unknown IDs at the end.
  const numericId = (id: string) => /^\d{15,20}$/.test(id) ? id.padStart(20, "0") : "";
  jelajah.sort((a, b) => {
    const left = numericId(a.videoId);
    const right = numericId(b.videoId);
    return left < right ? 1 : left > right ? -1 : 0;
  });

  return { key, all, jelajah, byVideoId };
}

export async function getPresetIndex(): Promise<PresetIndex> {
  const store = g[globalKey]!;
  let fileStat;
  try {
    fileStat = await stat(presetCacheFile());
  } catch {
    if (store.state) return store.state.index;
    return { key: "missing", all: [], jelajah: [], byVideoId: new Map() };
  }
  const key = `${fileStat.mtimeMs}:${fileStat.size}`;
  if (store.state?.key === key) return store.state.index;
  if (store.pending) {
    // Request lain sedang parse versi yang sama - ikut menunggu, jangan parse ulang.
    const pending = await store.pending.catch(() => null);
    if (pending) return pending;
  }

  const task = (async (): Promise<PresetIndex> => {
    let parsed: Record<string, RawEntry> = {};
    try {
      const raw = await readFile(presetCacheFile(), "utf8");
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === "object" && !Array.isArray(data)) {
        parsed = data as Record<string, RawEntry>;
      }
    } catch {
      parsed = {};
    }
    const index = buildIndex(key, parsed);
    const parses = (store.state?.parses ?? 0) + 1;
    store.state = { key, index, parses };
    store.pending = null;
    return index;
  })();

  store.pending = task;
  return task;
}

/** Entri by videoId (TikTok atau YouTube), urutan file pertama menang seperti dulu. */
export async function findPresetEntry(videoId: string): Promise<PresetEntry | null> {
  const index = await getPresetIndex();
  return index.byVideoId.get(videoId) ?? null;
}

/**
 * Perbarui URL putar satu video saja di file cache (dipakai saat URL CDN
 * kedaluwarsa). Entri video lain tidak disentuh. Tulis atomik seperti scraper.
 */
export async function updateCachedPlayUrl(videoId: string, freshPlayUrl: string): Promise<boolean> {
  try {
    const raw = await readFile(presetCacheFile(), "utf8");
    const data = JSON.parse(raw) as Record<string, RawEntry>;
    let changed = false;
    for (const [key, entry] of Object.entries(data)) {
      if (!(key.endsWith(`:${videoId}:all`) || key.endsWith(`:${videoId}`))) continue;
      const v = entry?.v;
      if (!v?.video) continue;
      v.video.playUrl = freshPlayUrl;
      v.video.playUrlNoWm = freshPlayUrl;
      changed = true;
    }
    if (!changed) return false;
    const file = presetCacheFile();
    const tmp = `${file}.tmp.${Date.now()}`;
    await writeFile(tmp, JSON.stringify(data));
    await rename(tmp, file);
    return true;
  } catch {
    return false;
  }
}
