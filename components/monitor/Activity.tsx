import { memo, useState } from "react";
import { csv, duration, num, rate, summarize, type EventRow } from "./analytics";

function download(rows: EventRow[]) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv(rows)], { type: "text/csv;charset=utf-8" }));
  a.href = url;
  a.download = "am-finder-aktivitas-" + Date.now() + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function distribution(rows: EventRow[], key: "device" | "source") {
  const counts = new Map<string, number>();
  for (const e of rows) counts.set(e[key], (counts.get(e[key]) ?? 0) + 1);
  return Array.from(counts, ([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

function Bars({
  title,
  items,
  total,
}: {
  title: string;
  items: { label: string; value: number }[];
  total: number;
}) {
  return (
    <section>
      <h3>{title}</h3>
      {total ? (
        items.map(({ label, value }) => (
          <div className="mn-bar" key={label}>
            {label}
            <i>
              <i style={{ width: (value * 100) / total + "%" }} />
            </i>
            <b>{num(value)}</b> {rate(value, total)}
          </div>
        ))
      ) : (
        <p>Belum ada data.</p>
      )}
    </section>
  );
}

function Analysis({ rows }: { rows: EventRow[] }) {
  const [kind, setKind] = useState("cari");
  const sample = rows.filter(e => e.kind === kind);
  const { n, mean, median, buckets } = summarize(sample);
  const hits = sample.filter(e => e.found).length;
  const total = sample.reduce((sum, e) => sum + e.presets, 0);
  const search = kind === "cari";
  return (
    <div className="mn-analysis">
      <div className="mn-row">
        <div className="mn-segment">
          <button aria-pressed={search} onClick={() => setKind("cari")}>
            Pencarian
          </button>
          <button aria-pressed={!search} onClick={() => setKind("url")}>
            Cek URL
          </button>
        </div>
        <span>
          {sample.length} dari {rows.length} aktivitas terbaru
        </span>
      </div>
      {sample.length ? (
        <>
          <dl className="mn-summary">
            <div>
              <dt>{search ? "Ada hasil" : "Ada preset"}</dt>
              <dd>{rate(hits, sample.length)}</dd>
            </div>
            <div>
              <dt>{search ? "Video ditemukan" : "Tautan preset"}</dt>
              <dd>{num(total)}</dd>
            </div>
            <div>
              <dt>Durasi rata-rata</dt>
              <dd>{duration(mean)}</dd>
            </div>
            <div>
              <dt>Durasi median</dt>
              <dd>{duration(median)}</dd>
            </div>
          </dl>
          <div className="mn-breakdown">
            <Bars title={`Durasi (${n})`} items={buckets} total={n} />
            <Bars title="Perangkat" items={distribution(sample, "device")} total={sample.length} />
            <Bars title="Sumber" items={distribution(sample, "source")} total={sample.length} />
          </div>
        </>
      ) : (
        <p className="mn-empty">Tidak ada {search ? "pencarian" : "pemeriksaan URL"} di aktivitas terbaru.</p>
      )}
    </div>
  );
}

const defaults = { query: "", source: "", kind: "", result: "", device: "", order: "new" };
const pageSize = 10;

export const Activity = memo(function Activity({
  rows,
  analysis,
}: {
  rows: EventRow[];
  analysis: boolean;
}) {
  const [filters, setFilters] = useState(defaults);
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(0);
  const { query, source, kind, result, device, order } = filters;
  function change(key: keyof typeof filters, value: string) {
    setFilters({ ...filters, [key]: value });
    setPage(0);
  }
  const devices = new Set(rows.map(e => e.device));
  if (device) devices.add(device);
  const matches = rows.filter(
    e =>
      (!kind || e.kind === kind) &&
      (!source || e.source === source) &&
      (!device || e.device === device) &&
      (!result || e.found === (result === "yes")) &&
      e.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (order === "slow") matches.sort((a, b) => (b.durationMs ?? -1) - (a.durationMs ?? -1));
  if (order === "fast") matches.sort((a, b) => (a.durationMs ?? Infinity) - (b.durationMs ?? Infinity));
  if (order === "old") matches.reverse();
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const count = [source, kind, result, device].filter(Boolean).length;
  if (analysis) return <Analysis rows={rows} />;
  return (
    <>
      <div className="mn-tools">
        <label className="mn-search">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            aria-label="Cari aktivitas"
            type="search"
            placeholder="Cari judul atau URL…"
            value={query}
            onChange={e => change("query", e.target.value)}
          />
        </label>
        <button className="mn-control" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M3 7h4m4 0h10M3 17h10m4 0h4" />
            <circle cx="9" cy="7" r="2" />
            <circle cx="15" cy="17" r="2" />
          </svg>
          Filter{count > 0 && " (" + count + ")"}
        </button>
        <select
          aria-label="Urutkan aktivitas"
          value={order}
          onChange={e => change("order", e.target.value)}
        >
          <option value="new">Terbaru</option>
          <option value="old">Terlama</option>
          <option value="slow">Paling lambat</option>
          <option value="fast">Tercepat</option>
        </select>
        <button
          className="mn-control"
          disabled={!matches.length}
          onClick={() => download(matches)}
          aria-label="Unduh hasil filter sebagai CSV"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
          </svg>
          CSV
        </button>
      </div>
      {expanded && (
        <div className="mn-filters">
          <select
            aria-label="Jenis aktivitas"
            value={kind}
            onChange={e => change("kind", e.target.value)}
          >
            <option value="">Semua jenis</option>
            <option value="cari">Pencarian</option>
            <option value="url">Cek URL</option>
          </select>
          <select
            aria-label="Hasil aktivitas"
            value={result}
            onChange={e => change("result", e.target.value)}
          >
            <option value="">Semua hasil</option>
            <option value="yes">Ketemu</option>
            <option value="no">Kosong</option>
          </select>
          <select aria-label="Sumber" value={source} onChange={e => change("source", e.target.value)}>
            <option value="">Semua sumber</option>
            <option>Browser</option>
            <option>Aplikasi</option>
          </select>
          <select aria-label="Perangkat" value={device} onChange={e => change("device", e.target.value)}>
            <option value="">Semua perangkat</option>
            {[...devices].sort().map(d => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <button
            onClick={() => {
              setFilters(defaults);
              setPage(0);
            }}
          >
            Atur ulang
          </button>
        </div>
      )}
      {matches.length ? (
        <table>
          <caption className="sr-only">Aktivitas terbaru, waktu relatif saat sinkronisasi</caption>
          <thead>
            <tr>
              {["Waktu", "Jenis", "Judul / URL", "Hasil", "Jumlah", "Durasi", "Perangkat", "Sumber"].map(
                h => (
                  <th key={h}>{h}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {matches.slice(current * pageSize, (current + 1) * pageSize).map((e, i) => (
              <tr key={i}>
                <td>{e.ago}</td>
                <td>{e.kind === "url" ? "Cek URL" : "Pencarian"}</td>
                <td dir="auto">{e.title.replace(/^(Cari Preset|URL Video): /, "")}</td>
                <td className={e.found ? "mn-green" : "mn-empty-result"}>
                  {e.found ? "Ketemu" : "Kosong"}
                </td>
                <td>
                  {num(e.presets)} {e.kind === "url" ? "preset" : "video"}
                </td>
                <td>{duration(e.durationMs)}</td>
                <td>
                  {e.device}
                  <span className="mn-source"> · {e.source}</span>
                </td>
                <td>{e.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mn-empty">
          {rows.length ? "Tidak ada aktivitas yang cocok." : "Belum ada aktivitas tercatat."}
        </p>
      )}
      <div className="mn-row mn-page">
        <span aria-live="polite">
          {matches.length} dari {rows.length} aktivitas terbaru
        </span>
        {pages > 1 && (
          <div>
            <button
              aria-label="Halaman sebelumnya"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              ←
            </button>
            {current + 1} / {pages}
            <button
              aria-label="Halaman berikutnya"
              disabled={current + 1 === pages}
              onClick={() => setPage(current + 1)}
            >
              →
            </button>
          </div>
        )}
      </div>
    </>
  );
});
