// Run with node scripts/monitor-check.mjs. Compile and execute in isolation:
// neither the real data directory nor the application's global store is used.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), "amf-test-"));
const require = createRequire(import.meta.url);
try {
  for (const file of ["lib/monitor", "lib/ip", "components/monitor/analytics"]) {
    const source = readFileSync(file + ".ts", "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    });
    writeFileSync(path.join(dir, path.basename(file) + ".js"), outputText);
  }
  process.chdir(dir);
  delete process.env.AMF_MONITOR_EXTENDED;
  const { recordCari, recordUrl, recordVisit, snapshot } = require(path.join(dir, "monitor.js"));
  const { parseSnapshot, summarize, csv, rate, hourlyPeaks } = require(path.join(dir, "analytics.js"));
  const empty = snapshot();
  assert.equal(empty.daily.length, 14);
  assert.equal(empty.daily.at(-1).visitors, null);
  assert.equal(rate(0, 0), "—");
  const web = new Headers({ "x-real-ip": "192.0.2.1" });
  const app = new Headers({ "x-real-ip": "192.0.2.2", cookie: "am_app=1" });
  for (const query of ["  A  B ", "a b", "constructor", "__proto__", "=1+1", "https://example.com/"]) {
    recordCari(web, { query, foundCount: query.startsWith("a") ? 0 : 4, ms: 800 });
  }
  for (const presets of [0, 2, 4]) {
    recordUrl(app, {
      url: "https://example.com/test?q=private",
      found: !!presets,
      presets,
      ms: 1000 * presets,
    });
  }
  const shot = snapshot();
  assert.deepEqual(shot.active, { app: 1, browser: 1, total: 2 });
  assert.deepEqual(shot.today, { visitors: 2, searches: 6, found: 2, notFound: 1 });
  assert.equal(shot.daily.at(-1).withCandidates, 5);
  assert.equal(shot.daily.at(-1).presetLinks, 6);
  assert.equal(shot.keywordsToday.length, 4);
  assert.deepEqual(shot.keywordsWeek[0], { word: "a b", count: 2 });
  assert.equal(shot.recent.length, 5);
  assert.doesNotMatch(JSON.stringify(shot), /192\.0\.2|private/);
  process.env.AMF_MONITOR_EXTENDED = "1";
  const parsed = parseSnapshot({ ok: true, ...snapshot() });
  assert.equal(parsed.recent.length, 8);
  const urls = parsed.recent.filter(e => e.kind === "url");
  assert.equal(summarize(urls).median, 2000);
  assert.equal(summarize(urls.slice(0, 2)).median, 3000);
  assert.equal(summarize(urls).mean, 2000);
  assert.equal(summarize([]).mean, null);
  assert.deepEqual(
    summarize(urls).buckets.map(b => b.value),
    [1, 1, 1, 0],
  );
  assert.match(csv([{ ...urls[0], title: '=example,"test"' }]), /"'=example,""test"""/);
  assert.throws(() => parseSnapshot({ ok: true, recent: [] }));
  const legacy = parseSnapshot({
    ...shot,
    ok: true,
    daily: undefined,
    recent: [
      {
        ...urls[0],
        durationMs: undefined,
        kind: undefined,
        ms: "1,2",
      },
    ],
  });
  assert.equal(legacy.recent[0].durationMs, 1200);
  assert.equal(legacy.recent[0].kind, "url");
  clearTimeout(globalThis.__amMonitor.timer);
  delete globalThis.__amMonitor;
  mkdirSync("data", { recursive: true });
  const date = shot.daily.at(-1).date;
  writeFileSync(
    "data/monitor.json",
    JSON.stringify({
      days: {
        [date]: {
          visitors: [],
          searches: 3,
          found: 0,
          notFound: 1,
        },
      },
    }),
  );
  recordCari(web, { query: "foo", foundCount: 1, ms: 300 });
  recordUrl(app, { url: "https://example.com", found: true, presets: 1, ms: 200 });
  assert.equal(snapshot().daily.at(-1).withCandidates, null);
  assert.equal(snapshot().daily.at(-1).presetLinks, null);
  // A repeated visit counts once. The rolling window continues across midnight WIB.
  clearTimeout(globalThis.__amMonitor.timer);
  delete globalThis.__amMonitor;
  writeFileSync("data/monitor.json", "{}");
  const realNow = Date.now;
  const t = Date.parse("2026-02-01T23:58:00+07:00");
  let now = t;
  try {
    Date.now = () => now;
    recordVisit(web);
    now += 60000;
    recordVisit(web);
    now += 60000;
    recordVisit(app);
    now += 60000;
    recordVisit(app);
    const first = snapshot();
    assert.deepEqual(first.daily.at(-2).hourly[23], { count: 1, at: t });
    assert.equal(first.daily.at(-1).date, "2026-02-02");
    assert.deepEqual(first.record, { count: 2, at: t + 120000 });
    assert.equal(first.daily.at(-1).hourly[1], null);
    assert.deepEqual(hourlyPeaks(first.daily)[0], first.record);
    now += 3600000;
    recordVisit(app);
    assert.equal(snapshot().daily.at(-1).hourly[1].count, 1);
    writeFileSync("data/monitor.json", JSON.stringify(globalThis.__amMonitor.state));
    clearTimeout(globalThis.__amMonitor.timer);
    delete globalThis.__amMonitor;
    assert.deepEqual(snapshot().record, first.record);
    for (let i = 0; i < 16; i++) {
      now += 86400000;
      recordVisit(web);
    }
    assert.deepEqual(snapshot().record, first.record);
    assert.equal(hourlyPeaks(snapshot().daily)[0], null);
    const noUsers = { count: 0, at: now };
    const hours = Array(24).fill(null);
    hours[1] = noUsers;
    const day = { ...snapshot().daily.at(-1), hourly: hours };
    assert.equal(hourlyPeaks([day])[0], null);
    assert.deepEqual(hourlyPeaks([day])[1], noUsers);
    assert.doesNotThrow(() =>
      parseSnapshot({ ...snapshot(), ok: true, daily: [...snapshot().daily.slice(0, -1), day] }),
    );
    assert.equal(Object.keys(globalThis.__amMonitor.state.days).length, 14);
  } finally {
    Date.now = realNow;
  }
  console.log("Monitor checks passed");
} finally {
  clearTimeout(globalThis.__amMonitor?.timer);
  process.chdir(root);
  rmSync(dir, { recursive: true, force: true });
}
