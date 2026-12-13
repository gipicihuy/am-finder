import { DatabaseSync, type StatementSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * Penyimpanan permanen khusus feed Jelajah.
 *
 * Beda dengan lib/amfinder.cache.json (cache pencarian: maks 400 entri,
 * TTL 24 jam - memang begitu desainnya), tabel ini tidak menghapus baris
 * karena umur. Baris cuma dibuang kalau melewati batas MAX_ROWS, dan video
 * yang terbukti hilang ditandai dead, bukan dihapus.
 *
 * File SQLite dibuka dengan WAL + busy_timeout karena bisa ditulis dari
 * beberapa proses sekaligus (app Next.js dan proses scraper terpisah).
 */

export type JelajahPresetRow = {
  rowid: number;
  video_id: string;
  url: string;
  platform: string;
  author: string | null;
  avatar: string | null;
  title: string | null;
  thumb: string | null;
  play_url: string | null;
  play_url_at: number | null;
  preset_count: number;
  preset_type: string | null;
  views: number | null;
  likes: number | null;
  published_at: number | null;
  first_seen: number;
  last_seen: number;
  dead: number;
  fresh_ts: number;
};

export type JelajahSegments = {
  /** rowid segmen BARU (fresh_ts >= 7 hari terakhir), urut fresh_ts menurun. */
  fresh: number[];
  /** Batas bucket hari di segmen BARU (untuk pengacakan per hari). */
  buckets: Array<{ start: number; end: number; day: number }>;
  /** rowid segmen LAMA, urut fresh_ts menurun. */
  old: number[];
  key: string;
  /** data_version SQLite + tulisan lokal; berubah = segmen disusun ulang. */
  version: number;
  at: number;
};

export const MAX_ROWS = 100_000;
export const FRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const SEGMENT_TTL_MS = 10 * 60 * 1000;

type StoreState = {
  db: DatabaseSync | null;
  file: string;
  statements: Map<string, StatementSync>;
  segments: JelajahSegments | null;
  backfilled: boolean;
  /** Berapa kali proses ini sendiri menulis (data_version tidak ikut berubah untuk itu). */
  localWrites: number;
};

const g = globalThis as typeof globalThis & { __amfJelajahStore?: StoreState };
if (!g.__amfJelajahStore) {
  g.__amfJelajahStore = { db: null, file: "", statements: new Map(), segments: null, backfilled: false, localWrites: 0 };
}

export function jelajahDbFile(): string {
  return process.env.JELAJAH_DB_FILE || path.join(process.cwd(), "data", "jelajah.sqlite");
}

/** true kalau store sudah berisi minimal satu baris. */
export function isJelajahStoreEmpty(): boolean {
  try {
    const db = open();
    const row = db.prepare("SELECT COUNT(*) AS n FROM presets").get() as { n: number } | undefined;
    return !row || row.n === 0;
  } catch {
    return false;
  }
}

function open(): DatabaseSync {
  const state = g.__amfJelajahStore!;
  const file = jelajahDbFile();
  if (state.db && state.file === file) return state.db;
  try {
    state.db?.close();
  } catch {
    /* sudah tertutup */
  }
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS presets (
      video_id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'tiktok',
      author TEXT,
      avatar TEXT,
      title TEXT,
      thumb TEXT,
      play_url TEXT,
      play_url_at INTEGER,
      preset_count INTEGER NOT NULL DEFAULT 0,
      preset_type TEXT,
      views INTEGER,
      likes INTEGER,
      published_at INTEGER,
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      dead INTEGER NOT NULL DEFAULT 0,
      fresh_ts INTEGER GENERATED ALWAYS AS (COALESCE(published_at, first_seen)) VIRTUAL
    );
    CREATE INDEX IF NOT EXISTS presets_fresh ON presets(fresh_ts DESC) WHERE dead = 0;
    CREATE INDEX IF NOT EXISTS presets_last_seen ON presets(last_seen);
  `);
  state.db = db;
  state.file = file;
  state.statements.clear();
  state.segments = null;
  state.localWrites = 0;
  return db;
}

/**
 * Versi data yang murah dicek tiap request: PRAGMA data_version naik kalau
 * koneksi LAIN (scraper/proses kedua) commit, sedangkan tulisan dari proses
 * ini sendiri dihitung lewat localWrites.
 */
function dataVersion(): number {
  try {
    const row = open().prepare("PRAGMA data_version").get() as { data_version?: number } | undefined;
    return Number(row?.data_version ?? 0);
  } catch {
    return 0;
  }
}

function noteLocalWrite(): void {
  const state = g.__amfJelajahStore;
  if (!state) return;
  state.localWrites += 1;
}

function stmt(sql: string): StatementSync {
  const state = g.__amfJelajahStore!;
  let s = state.statements.get(sql);
  if (!s) {
    s = open().prepare(sql);
    state.statements.set(sql, s);
  }
  return s;
}

const s = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const n = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;

/** createTime TikTok biasanya detik; simpan dalam milidetik. */
function toMillis(v: unknown): number | null {
  const num = n(v);
  if (num === null || num <= 0) return null;
  return num < 1e12 ? num * 1000 : num;
}

export type UpsertInput = {
  videoId: string;
  url: string;
  platform?: string;
  author?: string | null;
  avatar?: string | null;
  title?: string | null;
  thumb?: string | null;
  playUrl?: string | null;
  presetCount: number;
  presetType?: string | null;
  views?: number | null;
  likes?: number | null;
  publishedAt?: number | null;
};

/**
 * Simpan/perbarui satu video preset. first_seen dan published_at yang sudah
 * terisi tidak pernah ditimpa. Semua kegagalan diabaikan pemanggil.
 */
export function upsertPreset(input: UpsertInput, now = Date.now()): void {
  const playUrl = s(input.playUrl);
  stmt(`
    INSERT INTO presets
      (video_id, url, platform, author, avatar, title, thumb, play_url, play_url_at,
       preset_count, preset_type, views, likes, published_at, first_seen, last_seen, dead)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(video_id) DO UPDATE SET
      url = excluded.url,
      platform = excluded.platform,
      author = COALESCE(excluded.author, presets.author),
      avatar = COALESCE(excluded.avatar, presets.avatar),
      title = COALESCE(excluded.title, presets.title),
      thumb = COALESCE(excluded.thumb, presets.thumb),
      play_url = COALESCE(excluded.play_url, presets.play_url),
      play_url_at = CASE
        WHEN excluded.play_url IS NOT NULL THEN excluded.play_url_at
        ELSE presets.play_url_at END,
      preset_count = excluded.preset_count,
      preset_type = COALESCE(excluded.preset_type, presets.preset_type),
      views = COALESCE(excluded.views, presets.views),
      likes = COALESCE(excluded.likes, presets.likes),
      published_at = COALESCE(presets.published_at, excluded.published_at),
      last_seen = excluded.last_seen,
      dead = 0
  `).run(
    input.videoId,
    input.url,
    input.platform || "tiktok",
    s(input.author),
    s(input.avatar),
    s(input.title),
    s(input.thumb),
    playUrl,
    playUrl ? now : null,
    Math.max(0, Math.round(input.presetCount || 0)),
    s(input.presetType),
    n(input.views),
    n(input.likes),
    n(input.publishedAt),
    now,
    now,
  );
  noteLocalWrite();
  pruneIfNeeded();
}

/** Buang yang paling lama last_seen kalau melewati batas. */
function pruneIfNeeded(): void {
  const row = stmt("SELECT COUNT(*) AS n FROM presets").get() as { n: number } | undefined;
  if (!row || row.n <= MAX_ROWS) return;
  const excess = row.n - MAX_ROWS;
  stmt(`
    DELETE FROM presets WHERE rowid IN (
      SELECT rowid FROM presets ORDER BY last_seen ASC, rowid ASC LIMIT ?
    )
  `).run(excess);
  noteLocalWrite();
}

/** Perbarui URL putar satu baris saja. */
export function updatePlayUrl(videoId: string, playUrl: string, now = Date.now()): boolean {
  const res = stmt("UPDATE presets SET play_url = ?, play_url_at = ?, last_seen = ? WHERE video_id = ?").run(
    playUrl,
    now,
    now,
    videoId,
  );
  return Number(res.changes) > 0;
}

/** Tandai video hilang; baris tetap disimpan supaya tidak dicoba terus. */
export function markDead(videoId: string, now = Date.now()): void {
  stmt("UPDATE presets SET dead = 1, last_seen = ? WHERE video_id = ?").run(now, videoId);
  noteLocalWrite();
}

export function getPresetByVideoId(videoId: string): JelajahPresetRow | null {
  const row = stmt("SELECT rowid, * FROM presets WHERE video_id = ?").get(videoId);
  return (row as unknown as JelajahPresetRow) || null;
}

export function countPresets(): { total: number; fresh: number; dead: number } {
  const now = Date.now();
  const total = stmt("SELECT COUNT(*) AS n FROM presets").get() as { n: number };
  const fresh = stmt("SELECT COUNT(*) AS n FROM presets WHERE dead = 0 AND fresh_ts >= ?").get(
    now - FRESH_WINDOW_MS,
  ) as { n: number };
  const dead = stmt("SELECT COUNT(*) AS n FROM presets WHERE dead = 1").get() as { n: number };
  return { total: total.n, fresh: fresh.n, dead: dead.n };
}

/** Ambil baris halaman lewat rowid, urutannya disusun pemanggil. */
export function getRowsByRowids(rowids: number[]): Map<number, JelajahPresetRow> {
  const out = new Map<number, JelajahPresetRow>();
  if (!rowids.length) return out;
  const unique = [...new Set(rowids)];
  const placeholders = unique.map(() => "?").join(",");
  const rows = open()
    .prepare(`SELECT rowid, * FROM presets WHERE rowid IN (${placeholders})`)
    .all(...unique) as unknown as JelajahPresetRow[];
  for (const r of rows) out.set(r.rowid, r);
  return out;
}

/**
 * Daftar rowid segmen BARU dan LAMA, di-cache di memori.
 * Disusun ulang kalau jumlah/max(rowid) berubah atau sudah 10 menit
 * (batas jendela 7 hari bergeser seiring waktu).
 */
export function getSegments(now = Date.now()): JelajahSegments {
  const state = g.__amfJelajahStore!;
  const cutoff = now - FRESH_WINDOW_MS;
  const version = dataVersion() + state.localWrites;
  if (state.segments && state.segments.version === version && now - state.segments.at < SEGMENT_TTL_MS) {
    return state.segments;
  }

  const fresh: number[] = [];
  const buckets: Array<{ start: number; end: number; day: number }> = [];
  let lastDay = -1;
  for (const row of open()
    .prepare(
      "SELECT rowid, fresh_ts FROM presets WHERE dead = 0 AND play_url IS NOT NULL AND thumb IS NOT NULL AND fresh_ts >= ? ORDER BY fresh_ts DESC, rowid DESC",
    )
    .all(cutoff) as Array<{ rowid: number; fresh_ts: number }>) {
    const day = Math.floor(row.fresh_ts / 86_400_000);
    if (day !== lastDay) {
      buckets.push({ start: fresh.length, end: fresh.length, day });
      lastDay = day;
    }
    fresh.push(row.rowid);
    buckets[buckets.length - 1].end = fresh.length;
  }

  const old: number[] = (
    open()
      .prepare(
        "SELECT rowid FROM presets WHERE dead = 0 AND play_url IS NOT NULL AND thumb IS NOT NULL AND fresh_ts < ? ORDER BY fresh_ts DESC, rowid DESC",
      )
      .all(cutoff) as Array<{ rowid: number }>
  ).map((r) => r.rowid);

  const key = `${fresh.length}:${old.length}:${version}`;
  state.segments = { fresh, buckets, old, key, version, at: now };
  return state.segments;
}

/** Paksa susun ulang segmen (dipakai setelah backfill / tes). */
export function invalidateSegments(): void {
  const state = g.__amfJelajahStore;
  if (state) state.segments = null;
}

/**
 * Backfill sekali dari indeks lib/amfinder.cache.json saat tabel masih kosong.
 * Mengembalikan jumlah baris yang dimasukkan (0 kalau tidak perlu).
 */
export async function backfillFromCache(): Promise<{ inserted: number; fresh: number }> {
  const state = g.__amfJelajahStore!;
  if (state.backfilled) return { inserted: 0, fresh: 0 };
  state.backfilled = true;
  try {
    if (!isJelajahStoreEmpty()) return { inserted: 0, fresh: 0 };
    const { getPresetIndex } = await import("./preset-cache");
    const index = await getPresetIndex();
    let inserted = 0;
    for (const e of index.all) {
      if (!e.found || e.presetCount === 0) continue;
      if (!e.thumb || !e.thumb.startsWith("http")) continue;
      if (!e.url) continue;
      try {
        upsertPreset({
          videoId: e.videoId,
          url: e.url,
          platform: e.isYoutube ? "youtube" : "tiktok",
          author: e.author || null,
          avatar: e.avatar || null,
          title: e.title || null,
          thumb: e.thumb,
          playUrl: /^https?:/.test(e.playUrlNoWm || "") ? e.playUrlNoWm : /^https?:/.test(e.playUrl || "") ? e.playUrl : null,
          presetCount: e.presetCount,
          presetType: e.presetType,
          views: e.views,
          likes: e.likes,
          publishedAt: e.publishedAt ?? null,
        });
        inserted++;
      } catch {
        /* satu baris gagal, lanjut */
      }
    }
    invalidateSegments();
    const now = Date.now();
    const fresh = (
      stmt("SELECT COUNT(*) AS n FROM presets WHERE dead = 0 AND fresh_ts >= ?").get(
        now - FRESH_WINDOW_MS,
      ) as { n: number }
    ).n;
    return { inserted, fresh };
  } catch {
    return { inserted: 0, fresh: 0 };
  }
}

/**
 * Hook dari hasil lookup: simpan kalau video ini terbukti punya preset.
 * Bentuk row sama dengan keluaran lib/amfinder.js (--all).
 */
export function recordPresetFromRow(row: Record<string, unknown> | null | undefined): void {
  try {
    if (!row || row.found !== true) return;
    const presetLinks = Array.isArray(row.presetLinks) ? row.presetLinks : [];
    if (!presetLinks.length) return;
    const videoUrl = typeof row.videoUrl === "string" ? row.videoUrl : "";
    const videoId = String(row.videoId || videoUrl.match(/(?:video|photo|shorts)\/([0-9A-Za-z_-]+)/)?.[1] || "");
    if (!videoId || !videoUrl) return;
    const video = (row.video || {}) as Record<string, unknown>;
    const stats = (video.stats || {}) as Record<string, unknown>;
    const authorDetail = (row.authorDetail || {}) as Record<string, unknown>;
    const first = (presetLinks[0] || {}) as Record<string, unknown>;
    const playRaw = (video.playUrlNoWm as string) || (video.playUrl as string) || "";
    const platform = /youtube\.com|youtu\.be/.test(videoUrl) ? "youtube" : "tiktok";
    upsertPreset({
      videoId,
      url: videoUrl,
      platform,
      author: typeof row.author === "string" ? row.author : null,
      avatar: typeof authorDetail.avatar === "string" ? authorDetail.avatar : null,
      title:
        (typeof video.title === "string" && video.title) ||
        (typeof video.description === "string" && video.description) ||
        (typeof first.title === "string" ? first.title : null),
      thumb: (typeof video.cover === "string" && video.cover) || (typeof first.thumb === "string" ? first.thumb : null),
      playUrl: /^https?:/.test(playRaw) ? playRaw : null,
      presetCount: presetLinks.length,
      presetType: typeof first.type === "string" ? first.type : null,
      views: n(stats.views),
      likes: n(stats.likes),
      publishedAt: toMillis(video.createTime),
    });
  } catch {
    /* gagal simpan tidak boleh mengganggu hasil pencarian */
  }
}
