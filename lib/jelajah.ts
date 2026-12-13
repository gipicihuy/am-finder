/**
 * Urutan deterministik untuk feed Jelajah.
 *
 * Untuk pool N dan seed S, item ke-i di satu epoch = (offset + i*step) mod N
 * dengan step koprima N, jadi satu epoch = permutasi penuh tanpa pengulangan.
 * Offset/step diturunkan dari PRNG kecil (seed + epoch), bukan dengan
 * mengocok array - tidak ada alokasi seukuran N per request.
 */

export type JelajahCursor = { epoch: number; i: number };

export function parseCursor(raw: string | null): JelajahCursor {
  if (raw) {
    const m = raw.match(/^(\d{1,9}):(\d{1,9})$/);
    if (m) return { epoch: Number(m[1]), i: Number(m[2]) };
  }
  return { epoch: 0, i: 0 };
}

export function formatCursor(c: JelajahCursor): string {
  return `${c.epoch}:${c.i}`;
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

/** Offset & langkah untuk satu epoch; selalu sama untuk seed+epoch yang sama. */
export function permutationFor(seed: number, epoch: number, n: number): { offset: number; step: number } {
  if (n <= 1) return { offset: 0, step: 1 };
  const rand = mulberry32((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(epoch + 1, 0x85ebca6b)) >>> 0);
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

/**
 * Indeks item untuk satu halaman. Halaman tidak menyeberangi epoch supaya
 * cursor tetap sederhana; halaman terakhir satu epoch boleh lebih pendek.
 */
export function jelajahPage(
  seed: number,
  cursor: JelajahCursor,
  limit: number,
  n: number,
): { indices: number[]; nextCursor: string } {
  const epoch = n > 0 ? cursor.epoch : 0;
  const i = n > 0 ? Math.min(Math.max(0, cursor.i), n - 1) : 0;
  if (n === 0) return { indices: [], nextCursor: formatCursor({ epoch, i: 0 }) };

  const { offset, step } = permutationFor(seed, epoch, n);
  const count = Math.min(limit, n - i);
  const indices: number[] = new Array(count);
  for (let k = 0; k < count; k++) {
    indices[k] = (offset + (i + k) * step) % n;
  }

  const next: JelajahCursor = i + count >= n ? { epoch: epoch + 1, i: 0 } : { epoch, i: i + count };
  return { indices, nextCursor: formatCursor(next) };
}
