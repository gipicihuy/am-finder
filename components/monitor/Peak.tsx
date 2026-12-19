import { useState, type PointerEvent } from "react";
import type { ActivePeak, MonitorDay } from "@/lib/monitor";
import { hourlyPeaks, num, short } from "./analytics";

const zone = "Asia/Jakarta";
const date = new Intl.DateTimeFormat("id-ID", {
  timeZone: zone,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const time = new Intl.DateTimeFormat("id-ID", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
const hourLabel = (hour: number) => String(hour).padStart(2, "0");

function peakTime(p: ActivePeak) {
  return date.format(p.at) + " · " + time.format(p.at);
}

function HourChart({ hours, best }: { hours: (ActivePeak | null)[]; best: ActivePeak }) {
  const [hour, setHour] = useState<number | null>(null);
  const highest = hours.indexOf(best);
  const selected = hour ?? highest;
  const point = hours[selected];
  const position = ((selected + 0.5) / 24) * 100;
  const step = Math.max(1, Math.ceil(best.count / 3));
  const unit = 10 ** Math.floor(Math.log10(step));
  const tick = Math.ceil(step / unit) * unit;
  const label = hourLabel(selected) + ".00–" + hourLabel(selected) + ".59 WIB";
  const info = point ? num(point.count) + " aktif · " + peakTime(point) : "Belum ada data";
  function pick(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    setHour(Math.max(0, Math.min(23, Math.floor(((e.clientX - box.left) * 24) / box.width))));
  }
  return (
    <div className="mn-hour-chart">
      <div className="mn-hour-caption">
        Tertinggi per jam · WIB {hours.includes(null) && <span>– Belum ada data</span>}
      </div>
      <div
        className="mn-hours"
        style={{ marginLeft: tick >= 10000 ? 52 : undefined }}
        role="slider"
        aria-label="Puncak pengguna aktif per jam"
        aria-valuemin={0}
        aria-valuemax={23}
        aria-valuenow={selected}
        aria-valuetext={label + ", " + info}
        tabIndex={0}
        onPointerDown={e => {
          e.currentTarget.focus({ preventScroll: true });
          pick(e);
        }}
        onPointerMove={pick}
        onPointerLeave={e => {
          if (e.pointerType === "mouse") setHour(null);
        }}
        onPointerCancel={() => setHour(null)}
        onFocus={() => setHour(selected)}
        onBlur={() => setHour(null)}
        onKeyDown={e => {
          const keys: Record<string, number | null> = {
            ArrowLeft: Math.max(0, selected - 1),
            ArrowDown: Math.max(0, selected - 1),
            ArrowRight: Math.min(23, selected + 1),
            ArrowUp: Math.min(23, selected + 1),
            Home: 0,
            End: 23,
            Escape: null,
          };
          if (Object.hasOwn(keys, e.key)) {
            e.preventDefault();
            setHour(keys[e.key]);
          }
        }}
      >
        {[0, 1, 2, 3].map(i => (
          <div className="mn-hour-grid" key={i} style={{ bottom: (i * 100) / 3 + "%" }}>
            <span>{short(i * tick)}</span>
          </div>
        ))}
        {hours.map((p, i) => (
          <div key={i} className="mn-hour" data-best={p === best} data-hover={hour === i}>
            {p ? (
              <i data-zero={p.count === 0} style={{ height: (p.count / (3 * tick)) * 100 + "%" }} />
            ) : (
              <em />
            )}
            {(i === highest || (Math.abs(i - highest) > 1 && [0, 4, 8, 12, 16, 20, 23].includes(i))) && (
              <span>{hourLabel(i)}</span>
            )}
          </div>
        ))}
        {hour !== null && (
          <div
            className="mn-hour-tip"
            style={{ left: position + "%", transform: "translateX(-" + position + "%)" }}
          >
            <b>{label}</b>
            <div>{info}</div>
          </div>
        )}
      </div>
    </div>
  );
}

export function Peak({ days, record }: { days?: MonitorDay[]; record?: ActivePeak }) {
  const [span, setSpan] = useState(1);
  const hours = hourlyPeaks(days?.slice(-span) ?? []);
  const best = hours.reduce<ActivePeak | null>(
    (a, b) => (b && (!a || b.count > a.count || (b.count === a.count && b.at < a.at)) ? b : a),
    null,
  );
  return (
    <section className="mn-peak mn-box">
      <div className="mn-row">
        <h2>Puncak pengguna aktif</h2>
        <select
          aria-label="Periode puncak pengguna aktif"
          value={span}
          onChange={e => setSpan(Number(e.target.value))}
        >
          <option value={1}>Hari ini</option>
          <option value={7}>7 hari</option>
          <option value={14}>14 hari</option>
        </select>
      </div>
      <div className="mn-peak-body">
        <dl className="mn-peaks">
          <div>
            <dt>{span === 1 ? "Puncak hari ini" : "Puncak " + span + " hari"}</dt>
            <dd>{num(best?.count)}</dd>
            <dd>
              {best ? (span === 1 ? time.format(best.at) : peakTime(best)) + " WIB" : "Belum ada data"}
            </dd>
          </div>
          <div>
            <dt>Rekor sepanjang waktu</dt>
            <dd>{num(record?.count)}</dd>
            <dd>{record ? peakTime(record) + " WIB" : "Belum ada data"}</dd>
          </div>
        </dl>
        {best ? (
          <HourChart key={span} hours={hours} best={best} />
        ) : (
          <p className="mn-empty">Grafik akan muncul setelah ada aktivitas.</p>
        )}
      </div>
    </section>
  );
}
