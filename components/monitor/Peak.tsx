import { useState } from "react";
import type { ActivePeak, MonitorDay } from "@/lib/monitor";
import { hourlyPeaks, num } from "./analytics";

const timestamp = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const hourLabel = (hour: number) => String(hour).padStart(2, "0");

export function Peak({ days, record }: { days?: MonitorDay[]; record?: ActivePeak }) {
  const [span, setSpan] = useState(14);
  const [hour, setHour] = useState<number | null>(null);
  const hours = hourlyPeaks(days?.slice(-span) ?? []);
  const best = hours.reduce<ActivePeak | null>(
    (a, b) => (b && (!a || b.count > a.count || (b.count === a.count && b.at < a.at)) ? b : a),
    null,
  );
  const isRecord = !!record && best?.at === record.at;
  const peak = hour === null ? best : hours[hour];
  const selected = hour ?? hours.indexOf(best);
  const detail = peak ? timestamp.format(peak.at) + " WIB" : "Belum ada catatan";
  return (
    <section className="mn-peak mn-box">
      <div className="mn-row">
        <h2>Puncak pengguna aktif</h2>
        <div className="mn-segment">
          {[1, 7, 14].map(n => (
            <button
              key={n}
              aria-pressed={span === n}
              onClick={() => {
                setSpan(n);
                setHour(null);
              }}
            >
              {n === 1 ? "Hari ini" : n + " hari"}
            </button>
          ))}
        </div>
      </div>
      {best ? (
        <div className="mn-peak-body">
          <div>
            <div className="mn-peak-count">
              {num(peak?.count)}{" "}
              <span>
                {hour !== null
                  ? "aktif · jam " + hourLabel(hour)
                  : isRecord
                    ? "aktif · rekor tertinggi"
                    : "aktif dalam 5 menit"}
              </span>
            </div>
            <p>{detail}</p>
          </div>
          <div className="mn-hours" onMouseLeave={() => setHour(null)}>
            {hours.map((p, i) => (
              <div key={i} className={i === selected ? "mn-picked" : ""}>
                {p && <i style={{ height: (p.count / best.count) * 100 + "%" }} />}
                <span>{i % 3 === 0 || i === 23 ? hourLabel(i) : ""}</span>
              </div>
            ))}
            <input
              type="range"
              aria-label="Puncak per jam dalam WIB"
              min={0}
              max={23}
              value={selected}
              aria-valuetext={hourLabel(selected) + " WIB, " + num(peak?.count) + " aktif, " + detail}
              onChange={e => setHour(Number(e.target.value))}
              onMouseMove={e => {
                const box = e.currentTarget.getBoundingClientRect();
                setHour(
                  Math.max(0, Math.min(23, Math.floor(((e.clientX - box.left) * 24) / box.width))),
                );
              }}
              onBlur={() => setHour(null)}
              onKeyDown={e => {
                if (e.key === "Escape") setHour(null);
              }}
            />
          </div>
        </div>
      ) : (
        <p className="mn-no-peak">Belum ada aktivitas tercatat untuk periode ini.</p>
      )}
      {record && !isRecord && (
        <p className="mn-note">
          Rekor keseluruhan <b>{num(record.count)} aktif</b> · {timestamp.format(record.at)} WIB
        </p>
      )}
    </section>
  );
}
