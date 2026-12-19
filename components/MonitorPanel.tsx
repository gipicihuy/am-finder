"use client";

import { useState } from "react";
import { SectionOrnament } from "./Ornament";
import { Activity } from "./monitor/Activity";
import { Overview } from "./monitor/Overview";
import { useMonitor } from "./monitor/useMonitor";

const time = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const sections = ["Ringkasan", "Aktivitas", "Analisis"];

export function MonitorPanel() {
  const { data, synced, busy, error, interval, refresh, changeInterval } = useMonitor();
  const [view, setView] = useState(0);
  const status = error || (!interval ? "Dijeda" : data ? "Terhubung" : "Memuat");
  return (
    <>
      <div className="mn-head">
        <h1>
          <SectionOrnament />
          Monitor
        </h1>
        <div className="mn-sync">
          <span
            role="status"
            className={error ? "mn-warning" : status === "Terhubung" ? "mn-green" : ""}
          >
            {status}
          </span>
          {synced && (
            <time title="Sinkronisasi terakhir" dateTime={synced.toISOString()}>
              {time.format(synced)} WIB
            </time>
          )}
        </div>
        <div className="mn-actions">
          <select
            disabled={!data && !error}
            value={interval}
            aria-label="Interval pembaruan"
            onChange={e => changeInterval(Number(e.target.value))}
          >
            <option value={5000}>Otomatis · 5 dtk</option>
            <option value={15000}>Otomatis · 15 dtk</option>
            <option value={30000}>Otomatis · 30 dtk</option>
            <option value={0}>Manual</option>
          </select>
          <button
            className="mn-control"
            title="Perbarui sekarang"
            aria-label="Perbarui sekarang"
            disabled={busy}
            onClick={refresh}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6m-5 4a8 8 0 0 0 14 5l3-3m0 6v-6h-6" />
            </svg>
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mn-alert">
          {data
            ? "Data terakhir tetap ditampilkan dan mungkin sudah kedaluwarsa."
            : "Data belum bisa dimuat."}
          <button disabled={busy} onClick={refresh}>
            Coba lagi
          </button>
        </p>
      )}
      {!data && !error && (
        <div className="mn-skeleton" aria-busy="true">
          <div />
          <div />
          <div />
          <div />
        </div>
      )}
      {data && (
        <div className="mn-content" data-view={view}>
          <nav className="mn-mobile" aria-label="Bagian monitor">
            {sections.map((name, i) => (
              <button key={name} aria-pressed={view === i} onClick={() => setView(i)}>
                {name}
              </button>
            ))}
          </nav>
          <Overview data={data} />
          <section className="mn-activity mn-box" aria-label="Aktivitas terbaru">
            <div className="mn-tabs">
              <button aria-pressed={view !== 2} onClick={() => setView(1)}>
                Aktivitas terbaru
              </button>
              <button aria-pressed={view === 2} onClick={() => setView(2)}>
                Analisis sampel
              </button>
            </div>
            <Activity rows={data.recent} analysis={view === 2} />
          </section>
        </div>
      )}
    </>
  );
}
