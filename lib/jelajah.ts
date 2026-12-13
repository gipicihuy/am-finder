import type { JelajahSegments } from "./jelajah-store";

/**
 * Urutan feed Jelajah: utamakan video preset yang baru.
 *
 * Pool dibagi dua segmen (dari lib/jelajah-store.ts): BARU (fresh_ts dalam 7
 * hari terakhir) dan LAMA. Selama BARU masih ada, item diselipkan dengan pola
 * 3 BARU : 1 LAMA. BARU diurutkan per bucket hari (terbaru dulu) dan diacak di
 * dalam bucket memakai seed sesi. LAMA memakai permutasi deterministik
 * (offset + i*step) mod N dengan step koprima N.
 *
 * Cursor hanya menyimpan posisi (epoch, indeks BARU, indeks LAMA), jadi bisa
 * dihitung langsung tanpa state di server.
 */

export type JelajahCursor = { epoch: number; fresh: number; old: number };

export function parseJelajahCursor(raw: string | null): JelajahCursor {
  if (raw) {
    const m = raw.match(/^(\d{1,9}):(\d{1,9}):(\d{1,9})$/);
    if (m) return { epoch: Number(m[1]), fresh: Number(m[2]), old: Number(m[3]) };
  }
  return { epoch: 0, fresh: 0, old: 0 };
}

export function formatJelajahCursor(c: JelajahCursor): string {
  return `${c.epoch}:${c.fresh}:${c.old}`;
}

function hash32(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gcd(a: number, b: number): number {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

function permutation(seed: number, n: number): { offset: number; step: number } {
  if (n <= 1) return { offset: 0, step: 1 };
  const rand = mulberry32(seed);
  const offset = Math.floor(rand() * n) % n;
  let step = 1 + Math.floor(rand() * (n - 1));
  let guard = 0;
  while (gcd(step, n) !== 1 && guard++ < n) {
    step = (step % n) + 1;
    if (step >= n) step = 1;
  }
  if (gcd(step, n) !== 1) step = 1;
  return { offset, step };
}

/** Posisi logis i di segmen BARU -> indeks di array seg.fresh. */
function freshAt(seg: JelajahSegments, seed: number, epoch: number, i: number): number | null {
  if (i < 0 || i >= seg.fresh.length) return null;
  // cari bucket hari (bucket urut menurun, binary search).
  const buckets = seg.buckets;
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (buckets[mid].start <= i) lo = mid;
    else hi = mid - 1;
  }
  const b = buckets[lo];
  if (!b || i < b.start || i >= b.end) return null;
  const size = b.end - b.start;
  const { offset, step } = permutation(hash32(hash32(seed, epoch), b.day), size);
  const j = i - b.start;
  return seg.fresh[b.start + ((offset + j * step) % size)];
}

/** Posisi i di segmen LAMA -> indeks di array seg.old. */
function oldAt(seg: JelajahSegments, seed: number, epoch: number, i: number): number | null {
  if (i < 0 || i >= seg.old.length) return null;
  const n = seg.old.length;
  const { offset, step } = permutation(hash32(hash32(seed, epoch), 0x0dd), n);
  return seg.old[(offset + i * step) % n];
}

export function buildJelajahPage(
  seg: JelajahSegments,
  seed: number,
  cursor: JelajahCursor,
  limit: number,
): { rowids: number[]; nextCursor: string } {
  const freshLen = seg.fresh.length;
  const oldLen = seg.old.length;
  const rowids: number[] = [];
  let { epoch, fresh: fi, old: oi } = cursor;
  const maxLimit = Math.max(1, Math.min(limit, 10));

  // Putaran kosong: langsung mulai putaran baru dari yang baru.
  if (freshLen === 0 && oldLen === 0) {
    return { rowids, nextCursor: formatJelajahCursor({ epoch: epoch + 1, fresh: 0, old: 0 }) };
  }

  while (rowids.length < maxLimit) {
    const canFresh = fi < freshLen;
    const canOld = oi < oldLen;
    if (!canFresh && !canOld) {
      // Putaran habis: mulai epoch baru, urutan baru, kembali dari yang baru.
      if (rowids.length === 0) {
        epoch += 1;
        fi = 0;
        oi = 0;
        continue;
      }
      break;
    }
    let id: number | null = null;
    let pickFresh = false;
    if (canFresh && (!canOld || fi < (oi + 1) * 3)) pickFresh = true;
    if (pickFresh) {
      id = freshAt(seg, seed, epoch, fi);
      fi += 1;
    } else {
      id = oldAt(seg, seed, epoch, oi);
      oi += 1;
    }
    if (id !== null) rowids.push(id);
  }

  return { rowids, nextCursor: formatJelajahCursor({ epoch, fresh: fi, old: oi }) };
}
