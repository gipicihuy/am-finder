#!/usr/bin/env node
// Cek render satu preset di /demo-nav/render.
// Pakai: node scripts/am-render-check.mjs "<url preset>" [5mb|xml] [http://localhost:3000]
// Butuh Playwright (npm i -D playwright && npx playwright install chromium).
// Hasil (screenshot + ringkasan JSON) ada di /tmp/am-render-check/.
import { mkdirSync, writeFileSync } from "node:fs";

const [presetUrl, typeArg, baseArg] = process.argv.slice(2);
if (!presetUrl) {
  console.error('Pemakaian: node scripts/am-render-check.mjs "<url preset>" [5mb|xml] [baseUrl]');
  process.exit(2);
}
const type = typeArg === "xml" ? "xml" : "5mb";
const base = baseArg || "http://localhost:3000";
const outDir = "/tmp/am-render-check";
mkdirSync(outDir, { recursive: true });

const { chromium } = await import("playwright");
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
await page.addInitScript(() => {
  window.__lost = 0;
  document.addEventListener("webglcontextlost", () => { window.__lost++; }, true);
});

await page.goto(`${base}/demo-nav/render?url=${encodeURIComponent(presetUrl)}&type=${type}`, {
  waitUntil: "domcontentloaded",
  timeout: 60000,
});
await page.waitForTimeout(6000);

// Ambil sampel piksel dari canvas di beberapa waktu pemutaran.
const samples = [];
for (let i = 0; i < 4; i++) {
  const shot = `${outDir}/frame-${i}.png`;
  await page.screenshot({ path: shot });
  const stat = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return null;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = Math.max(1, Math.round((64 * canvas.height) / canvas.width));
    const ctx = c.getContext("2d");
    ctx.drawImage(canvas, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, sum2 = 0;
    const n = d.length / 4;
    for (let j = 0; j < d.length; j += 4) {
      const l = (d[j] + d[j + 1] + d[j + 2]) / 3;
      sum += l; sum2 += l * l;
    }
    const mean = sum / n;
    return { mean: Math.round(mean), std: Math.round(Math.sqrt(Math.max(0, sum2 / n - mean * mean))) };
  });
  samples.push({ shot, ...(stat || {}) });
  await page.waitForTimeout(1200);
}

const lost = await page.evaluate(() => window.__lost || 0);
const blank = samples.length > 0 && samples.every((s) => s.std !== undefined && s.std < 2 && (s.mean < 4 || s.mean > 251));
const summary = { presetUrl, type, samples, lost, errors, blank };
writeFileSync(`${outDir}/summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ blank, lost, errors: errors.length, samples: samples.map((s) => `${s.mean}/${s.std}`) }));
await browser.close();
process.exit(blank || lost || errors.length ? 1 : 0);
