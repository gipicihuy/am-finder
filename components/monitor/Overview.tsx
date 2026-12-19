import { memo, useState } from "react";
import { Peak } from "./Peak";
import type { MonitorDay } from "@/lib/monitor";
import { num, rate, short, type Snapshot } from "./analytics";

function metric(value: number | null | undefined) {
  return value != null && value >= 100_000_000 ? (
    <abbr title={num(value)} aria-label={num(value)}>
      {short(value)}
    </abbr>
  ) : (
    num(value)
  );
}

function Metrics({ data }: { data: Snapshot }) {
  const { active } = data;
  const today = data.daily?.at(-1) ?? { ...data.today, withCandidates: null, presetLinks: null };
  const yesterday = data.daily?.at(-2);
  const checks = today.found != null && today.notFound != null ? today.found + today.notFound : null;
  return (
    <dl className="mn-metrics">
      <div>
        <dt>Aktif · 5 menit</dt>
        <dd className="mn-value mn-green">{metric(active.total)}</dd>
        <dd className="mn-split">
          <span>
            Browser <b>{metric(active.browser)}</b>
          </span>
          <span>
            Aplikasi <b>{metric(active.app)}</b>
          </span>
        </dd>
        {active.total > 0 && (
          <dd
            role="img"
            className="mn-share"
            aria-label={`Browser ${rate(active.browser, active.total)}, aplikasi ${rate(active.app, active.total)}`}
          >
            <i style={{ width: (active.browser / active.total) * 100 + "%" }} />
          </dd>
        )}
      </div>
      <div>
        <dt>Pengunjung unik hari ini</dt>
        <dd className="mn-value">{metric(today.visitors)}</dd>
        <dd>
          Kemarin <b>{metric(yesterday?.visitors)}</b>
        </dd>
      </div>
      <div>
        <dt>Pencarian hari ini</dt>
        <dd className="mn-value">{metric(today.searches)}</dd>
        <dd>
          {today.withCandidates == null ? (
            <>
              Kemarin <b>{metric(yesterday?.searches)}</b>
            </>
          ) : (
            <>
              <b>{rate(today.withCandidates, today.searches)}</b> ada kandidat
            </>
          )}
        </dd>
      </div>
      <div>
        <dt>URL dengan preset hari ini</dt>
        <dd className="mn-value">{rate(today.found, checks)}</dd>
        <dd>
          <b>{metric(today.found)}</b> ketemu · <b>{metric(today.notFound)}</b> kosong
        </dd>
      </div>
    </dl>
  );
}

const dateFmt = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Jakarta",
});
type Key = keyof typeof names;
const names = { visitors: "Pengunjung", searches: "Pencarian", found: "Ketemu", notFound: "Kosong" };

function scale(max: number) {
  const step = Math.max(1, max / 4);
  const base = 10 ** Math.floor(Math.log10(step));
  const unit =
    [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(
      n => n * base >= step && Number.isInteger(n * base),
    ) ?? 10;
  return unit * base * 4;
}

function Trend({ data }: { data: Snapshot }) {
  const [span, setSpan] = useState(7);
  const [urls, setUrls] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const series: Key[] = !data.daily
    ? ["visitors"]
    : urls
      ? ["found", "notFound"]
      : ["visitors", "searches"];
  const days: MonitorDay[] =
    data.daily?.slice(-span) ??
    data.week.map(d => ({
      date: d.label,
      visitors: d.count || null,
      searches: null,
      found: null,
      notFound: null,
      withCandidates: null,
      presetLinks: null,
    }));
  const maximum = scale(Math.max(0, ...days.flatMap(d => series.map(k => d[k] ?? 0))));
  const x = (i: number) => (i * 100) / Math.max(1, days.length - 1);
  const y = (value: number) => 100 - (value * 100) / maximum;
  const label = (day: MonitorDay) => (data.daily ? dateFmt.format(new Date(day.date)) : day.date);
  const tip = hover == null ? null : days[hover];
  const available = days.some(d => series.some(k => d[k] != null));
  return (
    <section className="mn-trend mn-box">
      <div className="mn-row">
        <h2>Tren harian</h2>
        {data.daily && (
          <div className="mn-segment">
            {[7, 14].map(n => (
              <button
                key={n}
                aria-pressed={n === span}
                onClick={() => {
                  setHover(null);
                  setSpan(n);
                }}
              >
                {n} hari
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mn-row mn-legend">
        {series.map(k => (
          <span key={k}>{names[k]}</span>
        ))}
        {data.daily && (
          <button onClick={() => setUrls(v => !v)}>{urls ? "Lihat trafik" : "Lihat hasil URL"} →</button>
        )}
      </div>
      {!available ? (
        <p className="mn-empty">Belum ada data pada periode ini.</p>
      ) : (
        <div
          className="mn-plot"
          onMouseLeave={() => setHover(null)}
          onKeyDown={e => {
            if (e.key === "Escape") setHover(null);
          }}
        >
          {[0, 1, 2, 3, 4].map(tick => (
            <div className="mn-tick" key={tick} style={{ bottom: tick * 25 + "%" }}>
              <span>{short((maximum * tick) / 4)}</span>
            </div>
          ))}
          {series.map((key, j) => {
            const path = days
              .map((d, i) => {
                const v = d[key];
                return v == null ? "" : (days[i - 1]?.[key] == null ? "M" : "L") + x(i) + " " + y(v);
              })
              .join(" ");
            return (
              <div key={key} className={j ? "mn-line mn-second" : "mn-line"}>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  {!j && days.every(d => d[key] != null) && (
                    <path d={path + " L100 100 L0 100 Z"} fill="currentColor" opacity=".055" />
                  )}
                  <path
                    d={path}
                    vectorEffect="non-scaling-stroke"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </svg>
                {days.map(
                  (d, i) =>
                    d[key] != null && <i key={i} style={{ left: x(i) + "%", top: y(d[key]) + "%" }} />,
                )}
              </div>
            );
          })}
          {days.map((d, i) => {
            const title = label(d) + (data.daily && i === days.length - 1 ? " · hari ini" : "");
            return (
              <button
                key={i}
                className="mn-point"
                style={{ left: x(i) + "%", width: 100 / Math.max(1, days.length - 1) + "%" }}
                aria-label={[
                  title,
                  ...series.map(k => names[k] + " " + num(d[k])),
                  urls ? "Preset " + num(d.presetLinks) : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                onFocus={() => setHover(i)}
                onMouseEnter={() => setHover(i)}
                onClick={() => setHover(i)}
                onBlur={() => setHover(null)}
              >
                <span
                  className={days.length > 7 && ![0, 2, 4, 6, 8, 10, 13].includes(i) ? "mn-skip" : ""}
                >
                  {data.daily ? (
                    <>
                      {d.date.slice(-2)}
                      <em> {label(d).split(" ")[1]}</em>
                    </>
                  ) : (
                    d.date
                  )}
                </span>
              </button>
            );
          })}
          {tip && hover != null && (
            <div className="mn-guide" style={{ left: x(hover) + "%" }}>
              <div className="mn-tip" style={{ transform: "translateX(-" + x(hover) + "%)" }}>
                <b>
                  {label(tip)}
                  {data.daily && hover === days.length - 1 && " · hari ini"}
                </b>
                {series.map(k => (
                  <p key={k}>
                    {names[k]} <b>{num(tip[k])}</b>
                  </p>
                ))}
                {urls && (
                  <p>
                    Preset <b>{num(tip.presetLinks)}</b>
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <p className="mn-note">
        {data.daily ? (
          <>
            {label(days[0])} – {label(days[days.length - 1])} WIB · Hari ini masih berjalan
            {urls && days.at(-1)?.presetLinks != null && (
              <> · {num(days.at(-1)?.presetLinks)} tautan preset hari ini</>
            )}
          </>
        ) : (
          "7 hari · Hanya data pengunjung tersedia"
        )}
        {available && days.some(d => d.visitors == null) && " · Celah berarti data tidak tersedia"}
      </p>
    </section>
  );
}

function Keywords({ data }: { data: Snapshot }) {
  const [period, setPeriod] = useState<"keywordsToday" | "keywordsWeek" | "keywords">("keywordsWeek");
  const list = data[period];
  return (
    <section className="mn-keywords mn-box">
      <div className="mn-row">
        <h2>Kata kunci</h2>
        <div className="mn-segment">
          {(
            [
              ["keywordsToday", "Hari ini"],
              ["keywordsWeek", "7 hari"],
              ["keywords", "Semua"],
            ] as const
          ).map(([key, label]) => (
            <button key={key} aria-pressed={key === period} onClick={() => setPeriod(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {list.length ? (
        <ol>
          {list.map(({ word, count }, i) => (
            <li key={word}>
              <span>{i + 1}</span>
              <b dir="auto">{word}</b>
              <i aria-hidden="true">
                <i style={{ width: (100 * count) / Math.max(1, list[0].count) + "%" }} />
              </i>
              <strong>{num(count)}</strong>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mn-empty">Belum ada kata kunci tercatat.</p>
      )}
      <p className="mn-note">
        {period === "keywords"
          ? "Sepanjang waktu"
          : period === "keywordsToday"
            ? "Hari ini"
            : "7 hari terakhir"}{" "}
        · Maks. 8 teratas berdasarkan frekuensi
      </p>
    </section>
  );
}

export const Overview = memo(function Overview({ data }: { data: Snapshot }) {
  return (
    <>
      <Metrics data={data} />
      <Peak days={data.daily} record={data.record} />
      <div className="mn-panels">
        <Trend data={data} />
        <Keywords data={data} />
      </div>
    </>
  );
});
