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
  const { recordCari, recordUrl, snapshot } = require(path.join(dir, "monitor.js"));
  const { parseSnapshot, summarize, csv, rate } = require(path.join(dir, "analytics.js"));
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
  console.log("Monitor checks passed");
} finally {
  clearTimeout(globalThis.__amMonitor?.timer);
  process.chdir(root);
  rmSync(dir, { recursive: true, force: true });
}
