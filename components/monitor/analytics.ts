import type { ActivePeak, MonitorDay, MonitorSnapshot } from "@/lib/monitor";

export type EventRow = MonitorSnapshot["recent"][number];
export type Snapshot = Omit<MonitorSnapshot, "daily"> & { daily?: MonitorDay[] };

const integer = new Intl.NumberFormat("id-ID");
const decimal = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const seconds = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });
export const num = (n: number | null | undefined) => (n == null ? "—" : integer.format(n));
export const short = (n: number) => (n >= 10000 ? compact.format(n) : num(n));
export const rate = (n: number | null, total: number | null) =>
  n == null || !total ? "—" : decimal.format((n / total) * 100) + "%";
export const duration = (ms: number | null) =>
  ms == null ? "—" : ms < 1000 ? decimal.format(ms) + " ms" : seconds.format(ms / 1000) + " dtk";

const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const str = (s: unknown) => typeof s === "string";
function validPeak(p: ActivePeak) {
  return count(p?.count) && p.count > 0 && count(p.at) && Number.isFinite(new Date(p.at).getTime());
}

export function hourlyPeaks(days: MonitorDay[]) {
  const hours: (ActivePeak | null)[] = Array(24).fill(null);
  for (const day of days) {
    day.hourly?.forEach((peak, hour) => {
      if (peak && peak.count > (hours[hour]?.count ?? 0)) hours[hour] = peak;
    });
  }
  return hours;
}

const dayFields = [
  "visitors",
  "searches",
  "found",
  "notFound",
  "withCandidates",
  "presetLinks",
] as const;

// Validate before replacing the last good snapshot. Older servers send seconds
// formatted for id-ID and encode the event kind in the title.
export function parseSnapshot(body: unknown): Snapshot {
  const s = body as Snapshot & { ok: boolean };
  if (
    s?.ok !== true ||
    (s.record !== undefined && !validPeak(s.record)) ||
    !s.active ||
    !s.today ||
    ![
      s.active.app,
      s.active.browser,
      s.active.total,
      s.today.searches,
      s.today.visitors,
      s.today.found,
      s.today.notFound,
    ].every(count) ||
    s.active.total !== s.active.app + s.active.browser ||
    !Array.isArray(s.week) ||
    !s.week.every(d => str(d?.label) && count(d.count)) ||
    ![s.keywords, s.keywordsToday, s.keywordsWeek].every(
      list => Array.isArray(list) && list.every(k => str(k?.word) && count(k.count)),
    ) ||
    !Array.isArray(s.recent) ||
    (s.daily !== undefined &&
      (!Array.isArray(s.daily) ||
        s.daily.length !== 14 ||
        !s.daily.every(
          d =>
            /^\d{4}-\d{2}-\d{2}$/.test(d?.date) &&
            Number.isFinite(Date.parse(d.date)) &&
            (d.hourly === undefined ||
              (Array.isArray(d.hourly) &&
                d.hourly.length === 24 &&
                d.hourly.every(p => p === null || validPeak(p)))) &&
            dayFields.every(k => d[k] === null || count(d[k])),
        )))
  ) {
    throw new Error("Snapshot tidak valid");
  }
  const recent = s.recent.map(e => {
    if (
      !str(e?.title) ||
      !str(e.ago) ||
      !str(e.device) ||
      !str(e.source) ||
      !count(e.presets) ||
      typeof e.found !== "boolean"
    )
      throw new Error("Aktivitas tidak valid");
    const kind = e.kind ?? (e.title.startsWith("Cari Preset: ") ? "cari" : "url");
    if (kind !== "cari" && kind !== "url") throw new Error("Jenis aktivitas tidak valid");
    const ms =
      e.durationMs === undefined && typeof e.ms === "string"
        ? Math.round(Number(e.ms.replaceAll(".", "").replace(",", ".")) * 1000)
        : e.durationMs;
    return { ...e, kind, durationMs: count(ms) ? ms : null };
  });
  return { ...s, recent };
}

export function summarize(rows: EventRow[]) {
  const times = rows.flatMap(e => (e.durationMs == null ? [] : [e.durationMs])).sort((a, b) => a - b);
  const n = times.length;
  return {
    n,
    mean: n ? times.reduce((sum, t) => sum + t, 0) / n : null,
    median: n ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2 : null,
    buckets: [
      { label: "< 1 dtk", value: times.filter(t => t < 1000).length },
      { label: "1 – < 3 dtk", value: times.filter(t => t >= 1000 && t < 3000).length },
      { label: "3 – < 10 dtk", value: times.filter(t => t >= 3000 && t < 10000).length },
      { label: "≥ 10 dtk", value: times.filter(t => t >= 10000).length },
    ],
  };
}

export function csv(rows: EventRow[]) {
  function quote(value: string) {
    const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return [
    "Waktu relatif,Jenis,Judul,Hasil,Jumlah,Satuan,Durasi ms,Perangkat,Sumber",
    ...rows.map(e =>
      [
        quote(e.ago),
        e.kind,
        quote(e.title),
        e.found ? "Ada" : "Kosong",
        e.presets,
        e.kind === "url" ? "preset" : "kandidat",
        e.durationMs ?? "",
        quote(e.device),
        quote(e.source),
      ].join(","),
    ),
  ].join("\r\n");
}
