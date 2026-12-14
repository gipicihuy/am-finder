# Handoff Prompt untuk OpenCode: Sempurnakan WebGL Alight Motion Renderer (`/demo-nav/render`)

Salin prompt di bawah ini ke OpenCode untuk melanjutkan perbaikan WebGL preset renderer di repo `am-finder`.

---

```markdown
Tugas: Sempurnakan WebGL Alight Motion (AM) Preset Renderer di repo `/root/am-finder` (khusus `/demo-nav` dan `/demo-nav/render`) sampai SEMUA preset nyata (`5mb` & `xml`) bisa diimpor tanpa gagal, diputar mulus tanpa blank/crash/WebGL context lost, animasi & efek akurat 100% mirip Alight Motion, suara langsung menyala, dan ekspor MP4 berhasil dengan gambar + audio sinkron.

## 1. Konteks & Kode yang Sudah Ada
- Repo: `/root/am-finder` (Next.js 15 App Router + TypeScript, PM2 app `amfinder`).
- Riset format & frekuensi 42 preset: `docs/am-render-notes.md`.
- Server route aman pengambil paket preset (`5mb` Firebase `projectfiles.zip` & `xml` Google Drive/MediaFire/ZIP):
  - `app/api/preset-data/route.ts`
  - `lib/am/zip-reader.ts`
- Parser, easing, renderer WebGL2, audio mixer, dan MP4 exporter (client-side):
  - `lib/am/types.ts`
  - `lib/am/easing.ts`
  - `lib/am/parser.ts`
  - `lib/am/webgl-renderer.ts`
  - `lib/am/audio-mixer.ts`
  - `lib/am/mp4-muxer.ts`
  - `lib/am/exporter.ts`
- Halaman studio khusus (`/demo-nav/render`) & wiring dari `/demo-nav`:
  - `app/demo-nav/render/page.tsx`
  - `components/DemoWebRendererPage.tsx`
  - `components/DemoRenderContext.tsx`
  - `components/DemoBottomNavView.tsx`
  - `components/ResultView.tsx` & `components/PresetFeed.tsx` (hanya aktif saat `useDemoRender() !== null`)
  - `locales/{en,id,my,zh}.json` (kunci `webRender.*`)

## 2. Batasan Wajib (JANGAN DILANGGAR)
- JANGAN ubah halaman produksi (`/`, `/search`, `/search-test`, `/history`), `SideMenu.tsx`, `SiteHeader.tsx`, atau alur anti-scrape/keamanan (`lib/anti-scrape*.ts`, `guardRequest`, `withSecurityToken`).
- JANGAN menyalin kode, shader, atau aset secara verbatim dari situs lain atau APK; pelajari arsitektur & cara kerjanya saja lalu tulis implementasi sendiri.
- JANGAN commit file APK, hasil dekompilasi, atau file preset sampel ke repo.
- Author commit: `gipicihuy <154876480+gipicihuy@users.noreply.github.com>`, pesan singkat gaya repo, tanpa atribusi AI.

## 3. Referensi Arsitektur yang Wajib Dipelajari Sebelum Mengubah Kode
Pelajari cara kerja, arsitektur render loop, manajemen memori GPU, penanganan layer/efek, dan audio sync dari:
1. Bundel APK Alight Motion di `/tmp/am-apk` (jika belum ada, unduh ke `/tmp/am-apk` — khusus riset interoperabilitas `assets/effects/*.xml`):
   - Periksa koordinat layer (`acLayerNorm` vs `acScreenNorm`), parent-child hierarchy, `embedScene` precomp, `blending` (`mask`, `screen`, `linear-dodge`, `overlay`, `multiply`, dll), `lift` (Copy Background + clip mask/bounds), `pivot`, `skew`, dan rumus presisi tiap efek.
2. Dua referensi web runtime AM Player yang sudah stabil & mulus (amati lewat curl/DevTools, JANGAN salin kode):
   - `https://am.izzxd.my.id/player/preset?alight=https%3A%2F%2Falightcreative.com%2Fam%2Fshare%2Fu%2FnuOXeJbLWTMGjRjBdWzKKnFUrWs2%2Fp%2F3WfhYs96aW-3f90012056e82c43`
   - `https://am.zervida.my.id/runtime/preset.html`

## 4. Masalah Nyata yang Harus Diselesaikan Total
1. **WebGL Context Lost di Android Chrome** (ikon kanvas sedih putih saat memutar preset berat seperti `@dxmzprst`):
   - Tangani event `webglcontextlost` / `webglcontextrestored` dengan benar, batasi resolusi FBO preview di mobile (mis. maks `540x960` atau DPR cap) agar memori VRAM tidak meledak, cache uniform locations (`WebGLUniformLocation`) saat init, dan hindari alokasi FBO/tekstur berulang (`embedFbos` hanya dibuat saat dibutuhkan dan di-reuse, video texture upload hanya saat `currentTime` video berubah).
2. **Impor Semua Preset (`5mb` & `xml`) Tidak Boleh Gagal**:
   - Tangani ZIP dengan banyak file `.xml` (pilih scene utama yang benar, bukan sembarang `.xml` pertama — lihat kasus `@dxmzprst` yang punya 2 file `.xml` di dalam `projectfiles.zip` dan `manifest.txt`).
   - Tangani `alight.link`, `alight.page.link`, `alightcreative.com/am/share/...`, Google Drive, MediaFire, Dropbox, direct `.xml`/`.zip`/`.ampreset`.
   - Tangani `fillImage`, `fillVideo`, `embedScene`, `text`, `nullobj`, `audio`, serta aset dengan skema `amproj:`, `content://`, `sample:`, `am:`.
3. **Akurasi Pergerakan, Transisi, & Efek 100% Mendekati Alight Motion**:
   - Audit & perbaiki seluruh kurva keyframe (`cubicBezier`, `reverse <curve>`, `elastic`, `step`, `cyclic`, dan keyframe `t < 0` atau `t > 1` akibat trim klip).
   - Audit `lift` (Copy Background) agar menghormati batas shape (`.rect`, `.roundrect`, `.circle`), transform layer, dan `opacity`/`fade`.
   - Audit `blending="mask"` (matte/clipping layer di AM!) dan blend mode lain (`screen`, `linear-dodge`, `multiply`, `overlay`, `lighten`, `darken`, `exclude`, `subtract`).
   - Audit efek paling sering muncul: `tile` (mirror, vertoffs, phase, scale, angle), `wavewarp2`, `oscillate`/`oscillate3`, `swing`/`swing2`, `motionblur2/3/4`, `gaussianblur`, `dblur`, `zoomblur3`, `circularripple2`, `rgbsep`, `exposure`, `satvib`, `brightcont2`, `hueshift`, `vignette`, `wipe2`, `randomdisplace`, `stretch2`, `pulsate2`, `lumakey3`, `swirl4`, `spin`, `displacemap3`, `colorhot`, `flip3`.
4. **Audio Langsung Sinkron & Tidak Double / Mute**:
   - Suara langsung aktif sejak awal (seperti feed video), sinkron dengan seek & loop, bebas double audio, dan aman terhadap `NotAllowedError` autoplay.
5. **Pengujian Massal Wajib (Bukan Cuma Build)**:
   - Uji impor + parsing + render WebGL2 multi-frame (`t=0`, `t=25%`, `t=50%`, `t=80%`) pada **minimal 20–30 preset nyata** (`5mb` & `xml` dari `data/jelajah.sqlite` dan `data/ttsearch.cache.json`) melalui headless Chromium CDP.
   - Pastikan: **0 gagal impor, 0 blank/hitam/putih total, 0 `webglcontextlost`, 0 exception JS/GLSL**, dan bandingkan hasil visual dengan frame video TikTok aslinya.
   - Uji juga alur **Ekspor MP4** sampai menghasilkan file `.mp4` valid (cek dengan `ffprobe`/`ffmpeg` bahwa stream video + audio ada dan durasi sesuai).
   - Verifikasi `npx tsc --noEmit` dan `npx next build` lolos, restart `pm2 restart amfinder`, lalu commit & push ke `main`.
```
