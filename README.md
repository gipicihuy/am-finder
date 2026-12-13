# am finder by givy

untuk mendapatkan link preset alight motion dari link video tiktok

Tempel link video TikTok, aplikasi menelusuri deskripsi akun, halaman link-in-bio, dan kolom komentar video itu, lalu menampilkan link preset Alight Motion yang ditemukan. Setiap hasil punya tombol salin dan tombol buka langsung.

## Fitur

- Cari link preset dari link video TikTok
- Tab **Jelajah** di `/demo-nav`: feed vertikal tak berujung berisi video preset terverifikasi
- Saat pencarian jalan hanya ada indikator loading, tanpa rincian langkah yang sedang dibuka
- Hasil berupa kartu preset: link 5mb, link xml Google Drive, judul, ukuran file, dan sumbernya
- Kalau link preset tidak ada, cukup ditulis tidak ditemukan
- Riwayat pencarian tersimpan di peramban, tanpa akun
- Pilihan link lain (tautan di bio, link-in-bio) ikut ditampilkan kalau ada
- Tombol silang di kolom pencarian untuk menghapus link sekaligus
- Label meta: Akun, Komentar, Views, Likes
- Tampilan rapat di layar ponsel, tanpa geser samping

## Cara pakai

1. Buka aplikasinya
2. Tempel link video TikTok, misalnya `https://www.tiktok.com/@akun/video/1234567890`
3. Tekan `Cari preset`
4. Tunggu log berjalan, hasilnya muncul sendiri

## Log & Notifikasi Discord Webhook (dan Telegram)

Sistem notifikasi dan alert terpusat ke Discord Webhook (dan Telegram khusus kunjungan).

| Variabel Environment | Saluran / Tujuan | Keterangan |
| --- | --- | --- |
| `DISCORD_WEBHOOK_TIKTOK` / `DISCORD_WEBHOOK_TIKTOK_YOUTUBE` | Webhook Pencarian TikTok & YouTube | Log pencarian baru via URL video TikTok / YouTube lengkap dengan deteksi platform dan info visitor |
| `DISCORD_WEBHOOK_SEARCH` | Webhook Pencarian Keyword | Log pencarian baru via kata kunci / query |
| `DISCORD_WEBHOOK_WHATSAPP` | Webhook Saluran WA | Notifikasi saat preset berhasil diekstrak dari Saluran WhatsApp (dedupe 10m) |
| `DISCORD_WEBHOOK_TELEGRAM` | Webhook Saluran Telegram | Notifikasi saat preset berhasil diekstrak dari Channel Telegram (dedupe 10m) |
| `DISCORD_WEBHOOK_ERROR` | Webhook Server Error | Tangkapan error server & scraper (throttle 60s per error identik) |
| `DISCORD_WEBHOOK_ACTIVITY` | Webhook Aktivitas Bot | Deteksi bot ringan, crawler verified, UA scraper, dan handshake gagal |
| `DISCORD_WEBHOOK_SECURITY` | Webhook Security Alert | Alert flood/DDoS, lonjakan trafik global (RPS), dan tripwire scraping dengan tombol aksi 1-klik |
| `TELEGRAM_BOT_TOKEN` | Bot Telegram | Token bot Telegram khusus beacon kunjungan biasa (`kind: visit`) |
| `TELEGRAM_CHAT_ID` | Chat Telegram | ID chat penerima log kunjungan |

### Konfigurasi Keamanan, Auto-Block & Quick-Action 1-Klik

Alert security di Discord menyertakan **tombol aksi 1-klik** dan tautan bertanda tangan kriptografis (`sig`). Admin dapat langsung menekan tombol/link di Discord (HP atau PC) untuk:
- `[🚫 Blokir 1 Jam]`
- `[🚫 Blokir Selamanya]`
- `[✅ Buka Blokir (Unblock)]`

Tanpa perlu mengetik curl atau membuka terminal.

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `SECURITY_GLOBAL_RPS` | `60` | Ambang lonjakan request/detik seluruh server untuk memicu alert security |
| `AUTO_BLOCK` | `1` | Set `1` untuk mengaktifkan pemblokiran IP otomatis bila penyerang memicu strike berulang / tripwire kritis |
| `AUTO_BLOCK_MINUTES` | `60` | Durasi pemblokiran otomatis dalam satuan menit |

### Endpoint Admin IP Blocklist

Endpoint admin dilindungi autentikasi token admin (`Authorization: Bearer $AMF_ADMIN_TOKEN`):

- **Blokir IP**:
  ```bash
  curl -X POST https://<domain>/api/admin/block \
    -H "Authorization: Bearer $AMF_ADMIN_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"ip": "1.2.3.4", "reason": "DDoS/Flood", "ttlMinutes": 60}'
  ```
- **Lepas Blokir (Unblock)**:
  ```bash
  curl -X POST https://<domain>/api/admin/unblock \
    -H "Authorization: Bearer $AMF_ADMIN_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"ip": "1.2.3.4"}'
  ```
- **Lihat Daftar Blokir**:
  ```bash
  curl -X GET https://<domain>/api/admin/blocklist \
    -H "Authorization: Bearer $AMF_ADMIN_TOKEN"
  ```

## Log kunjungan ke Telegram (opsional)

Setiap kunjungan halaman (`POST /api/v1/event`, dipanggil dari browser) dikirim ke bot Telegram berisi info visitor (IP, kota, device, baterai). Pencarian telah dipindahkan ke Discord Webhook.

## Stack

- Next.js 15 (App Router) dan React 19
- TypeScript
- Tailwind CSS 4 dengan variabel desain di `app/globals.css`
- `lib/amfinder.js`, skrip penelusuran yang sama seperti versi sebelumnya, dijalankan sebagai proses anak dari rute API

## Pengembangan

```bash
npm install
npm run dev        # server pengembangan
npm run typecheck  # cek tipe
npm run build      # build produksi
npm start          # jalankan build produksi
```

## API publik & API key

Endpoint JSON (bukan SSE) untuk mengambil link preset dari satu link video:

```bash
curl -s "https://amfinder.web.id/api/public/v1/find?url=https://www.tiktok.com/@akun/video/1234567890" \
  -H "Authorization: Bearer amf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

Autentikasi lewat header `Authorization: Bearer amf_...`, header `X-API-Key: amf_...`,
atau parameter `apikey=` (paling gampang buat dites langsung dari browser):

```
https://amfinder.web.id/api/public/v1/find?url=<link video>&apikey=amf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Catatan: key di URL bisa tercatat di log server, riwayat browser, dan proxy. Untuk
pemakaian serius, lebih aman pakai header. Key asli hanya ditampilkan sekali saat
dibuat. Yang disimpan di `data/apikeys.json` cuma hash SHA-256 + prefix.

Batasan:

- Burst 5 request / 10 detik per key.
- Kuota harian per key (bisa `unlimited`), reset 00:00 WIB.
- Plafon global API per hari lewat `AMF_API_GLOBAL_DAILY` (default `3000`).
- Hanya respons 2xx yang dihitung. Request 400/401/429 tidak dihitung; kalau
  sumber video gagal (5xx), kuota dikembalikan.
- Respons 429 menyertakan `Retry-After`; semua respons terautentikasi punya
  `X-RateLimit-Limit`, `X-RateLimit-Remaining`, dan `X-RateLimit-Reset`.

Status yang mungkin muncul: `400 invalid_url`, `401 missing_key` /
`invalid_key` / `key_revoked` / `key_expired`, `429 burst_limit` /
`daily_quota_exceeded`, `503 tikwm_quota` / `global_daily_cap` /
`server_busy`, dan `502 upstream_error`.

### Kelola key

Token admin dibuat otomatis di `data/.admin-token` (permission `0600`) saat
server pertama jalan, atau pakai `AMF_ADMIN_TOKEN` dari env. Token ini tidak
pernah ditulis ke log atau respons.

```bash
node scripts/apikey.mjs create --name "Partner" --limit 50 --days 30
node scripts/apikey.mjs list
node scripts/apikey.mjs update <id> --limit unlimited --days never
node scripts/apikey.mjs revoke <id>
```

Alternatif yang lebih ringkas (cocok untuk Termux), `apikey/amfinder.js`, tanpa dependency
dan tanpa nama user. Token admin diisi sekali lalu disimpan di `~/.amfinder.json`:

```bash
node apikey/amfinder.js                       # menu interaktif
node apikey/amfinder.js new                   # key acak, unlimited
node apikey/amfinder.js new KEY-BUATAN-SENDIRI --limit 100 --days 7
node apikey/amfinder.js new --free            # 50/hari, 30 hari
node apikey/amfinder.js list
node apikey/amfinder.js revoke 2              # nomor dari list
```

Key custom harus 12-64 karakter (huruf, angka, `_`, `-`) dan unik. Field `key` di
`POST /api/admin/keys` juga menerimanya; `name` opsional.

Script memanggil endpoint admin (`/api/admin/keys`) dengan
`AMF_BASE_URL` (default `http://127.0.0.1:3000`); script tidak menulis
`data/apikeys.json` langsung. Folder `data/` sudah masuk `.gitignore`.

## Deploy otomatis (GitHub ↔ VPS)

Repo ini dua arah sinkron dengan VPS yang menjalankan website:

- **GitHub → VPS**: systemd timer `amfinder-deploy` (tiap 1 menit) mengambil commit baru, membangunnya di worktree terpisah `/root/amfinder-build`, lalu menukar `.next` dan menjalankan `pm2 reload amfinder`. Kalau build gagal, `.next` yang lama tidak disentuh dan website tetap berjalan.
- **VPS → GitHub**: `amfinder-sync push` (dijalankan setelah satu rangkaian perubahan selesai). Timer cadangan `amfinder-push-idle` (tiap 10 menit) mendorong perubahan yang sudah diam ≥ 15 menit.

Aturan keamanan: tidak pernah force push, tidak pernah menghapus perubahan lokal, menolak push yang berisi rahasia, dan melewati deploy kalau working tree sedang berubah.

```bash
amfinder-sync push   # dorong perubahan lokal sekarang
amfinder-sync deploy # tarik + build + reload sekarang
tail -f /var/log/amfinder-sync.log
```

## Ubah teks tombol, header, dan footer

Semua label tombol, tulisan status, nama merek, dan isi footer ada di **`ui.json`** di root proyek:

```json
{
  "buttons": {
    "search": "Search",
    "searching": "Searching",
    "paste": "Paste link",
    "copy": "Copy link",
    "copied": "Copied",
    "openPreset": "Open preset",
    "openFile": "Get file"
  },
  "states": {
    "loading": "Searching",
    "notFound": "Video ini tidak mengandung preset!",
    "noLink": "Link preset tidak ditemukan!",
    "shareSources": "Sumber lain",
    "shareChat": "Chat WA",
    "shareChannel": "Saluran WA",
    "shareGroup": "Grup WA",
    "shareTelegram": "Telegram",
    "howTitle": "Step by step",
    "howSteps": [
      "Paste a TikTok video link",
      "AM Preset Finder scans the video, bio and comments",
      "Preset links are extracted automatically",
      "Copy the preset you need"
    ]
  },
  "header": {
    "brand": "AM Preset Finder",
    "tagline": "Find Alight Motion presets from any TikTok link",
    "byline": "• By Givy •"
  },
  "footer": {
    "brand": "AM Preset Finder",
    "note": "Paste a TikTok link and get the Alight Motion preset links hidden in its description, bio, comments and replies. No account, no ads, no tracking.",
    "columns": [
      {
        "title": "Support",
        "items": [
          { "label": "Sociabuzz", "href": "https://sociabuzz.com/givyo/tribe" },
          { "label": "Saluran WhatsApp", "href": "https://whatsapp.com/channel/0029Vb6dsXw6xCSY9sn9aD2r" }
        ]
      },
      {
        "title": "Legal",
        "items": [
          { "label": "Terms of Service", "href": "/terms" },
          { "label": "Privacy Policy", "href": "/privacy" }
        ]
      }
    ],
    "copyright": "© 2026 Givy. All rights reserved.",
    "disclaimer": "Not affiliated with TikTok or Alight Motion."
  }
}
```

Seluruh tampilan situs ditulis dalam bahasa Inggris, jadi isi `ui.json` juga berbahasa Inggris.

- `buttons.*` = button labels. `search` runs while idle, `searching` while a search runs, `paste` = label of the paste-from-clipboard button at the right side of the field, `openPreset` for 5MB links, `openFile` for XML files.
- `states.loading` = spinner caption, `states.notFound` = caption shown when no preset link exists.
- `states.howTitle` = heading above the idle steps (`Step by step`), `states.howSteps` = the numbered steps shown before the first search. The numbers are drawn as accent circles (26px), not as text glyphs.
- `header.brand` = brand name in the top block, `header.tagline` = one line under it, `header.byline` = the "By Givy" line in accent color.
- `footer.brand` = brand name next to the Alight Motion mark, `footer.note` = short honest description paragraph, `footer.columns` = link columns (uppercase accent titles; `items` with `href` become links, without `href` they render as plain lines).
- `footer.copyright` and `footer.disclaimer` = the two lines on the bottom bar.
- `href` starting with `#` scrolls to that part of the page, anything else opens in a new tab. Do not delete `id="tt"` and `id="top"` from the code.
- Columns and items can be added or removed freely.
- Every key in this JSON must stay complete. Deleting a key fails `npm run build` with a clear message, so no text disappears silently.
- After editing, restart `npm run dev` (or run `npm run build` then `npm start`). The JSON is read at compile time, so changes show up after a rebuild.


## Struktur

```
app/
  api/find/route.ts   # endpoint SSE, memanggil scraper
  page.tsx            # halaman utama
  layout.tsx          # kerangka halaman: header atas dan footer bawah
  globals.css         # token warna, tipografi, dan gaya
components/
  Finder.tsx          # form, riwayat, keadaan aplikasi
  ResultView.tsx      # kartu hasil dan baris preset
  SiteFooter.tsx      # footer panel merek + kolom tautan
  AmLogo.tsx          # logo Alight Motion (SVG inline)
  Ornament.tsx        # ornamen SVG dekoratif
lib/
  ui.ts               # pembaca ui.json bertipe
  types.ts            # tipe data hasil
  amfinder.js         # penelusur link preset (dijalankan via child process)
public/fonts/         # font AXGC (regular sampai extrabold, dari Red_Corner_fonts.zip)
ui.json               # label tombol, teks status, isi footer
DESIGN.md             # catatan arah desain
```

## Cara kerja singkat

Hasil `--all` juga memuat `authorDetail.avatar` (foto profil kreator), `video.cover`, dan `video.playUrl` (klip video) supaya UI bisa menampilkan preview. `app/api/find/route.ts` menerima `?url=...`, memvalidasi, lalu menjalankan `node lib/amfinder.js <url> --raw --all`. Log penelusuran dibaca dari stderr dan dikirim ke peramban lewat Server-Sent Events; hasil JSON dibaca dari stdout dan dikirim sebagai event terakhir. Maksimal 3 pencarian berjalan bersamaan.

## Jelajah (/demo-nav)

Feed vertikal ala TikTok/Shorts berisi video preset Alight Motion yang sudah terverifikasi
(`found === true` dan `presetLinks.length > 0` di `lib/amfinder.cache.json`). Hanya item TikTok
yang punya thumb dan URL putar; dedupe per `videoId`.

- API: `GET /api/jelajah?seed&cursor&limit` (maks 10) -> `{ ok, items, nextCursor, total }`.
  Urutannya deterministik per seed: `item ke-i = (offset + i*step) mod N` dengan `step` koprima N,
  jadi satu putaran penuh tidak mengulang video. Saat satu putaran habis, epoch naik dan
  offset/step baru diturunkan. Tidak ada array seukuran pool yang dialokasikan per request.
- Cache tidak pernah di-parse per request: `lib/preset-cache.ts` menyimpan indeks ringkas
  yang di-memoize berdasarkan mtime + size file. Dipakai juga oleh `lib/explore.ts` dan
  `/api/video/[id]`.
- Video diputar langsung dari URL CDN di cache (`referrerPolicy="no-referrer"`), bukan lewat
  VPS. Sudah diuji di Chromium: CDN TikTok mengizinkan pemutaran lintas-origin tanpa referer,
  jadi tidak perlu proxy. Kalau URL di cache kedaluwarsa, URL diminta ulang satu per satu
  lewat `/api/jelajah/refresh?id=` (dedupe per id, menghormati kuota tikwm).
- Scroll hanya memuat halaman berikutnya dari indeks; tidak ada scraping, tikwm, atau ffmpeg
  yang dipicu oleh scroll.

### Penyimpanan permanen

Pool Jelajah tidak memakai cache pencarian (`lib/amfinder.cache.json` dibatasi 400 entri
dengan TTL 24 jam - memang begitu desainnya). Ada penyimpanan terpisah
`data/jelajah.sqlite` (SQLite bawaan Node 22, WAL + busy_timeout karena scraper bisa
menulis bersamaan):

- Tabel `presets` di-upsert setiap lookup menemukan preset; `first_seen` dan
  `published_at` yang sudah terisi tidak ditimpa, tidak ada penghapusan karena TTL.
- `fresh_ts = COALESCE(published_at, first_seen)` menentukan segmen BARU (7 hari terakhir).
- Video yang terbukti hilang (404 saat refresh) ditandai `dead = 1`, bukan dihapus.
- **Batas 100.000 baris** - kalau lewat, baris dengan `last_seen` paling lama dibuang.
- Backfill sekali dari cache pencarian yang ada saat tabel masih kosong.

Urutan feed: segmen BARU (bucket hari, diacak per seed sesi) diselipkan dengan segmen
LAMA rasio 3:1 selama BARU masih ada; setelah keduanya habis, epoch naik dan putaran baru
dimulai lagi dari yang baru.

**Fase 2 (belum dikerjakan, keduanya butuh kuota tikwm):**
- Deteksi viral lewat pengecekan ulang jumlah view berkala.
- Worker penemu video baru (menjalankan pencarian + find di latar belakang) supaya pool
  Jelajah bertambah tanpa bergantung pada hasil pencarian pengguna.

## Catatan

- Penelusuran bergantung pada halaman TikTok dan tautan pihak ketiga. Kalau struktur halamannya berubah, hasilnya bisa kosong.
- Tidak semua video punya link preset. Keadaan kosong bukan kegagalan, memang tidak ada link di video itu.
- Link preset berasal dari unggahan kreator lain, bukan dari aplikasi ini.
- Hasil penelusuran disimpan sementara di `lib/amfinder.cache.json` (sudah masuk `.gitignore`).

## APK Android

Aplikasi Android (WebView pembungkus situs) ada di folder `android/` dan dibangun oleh GitHub Actions:

1. Buka tab **Actions → Build APK → Run workflow** (atau push perubahan di `android/`).
2. Setelah selesai, buka run-nya → bagian **Artifacts** → unduh `amfinder-apk`.
3. Install APK itu di HP (Play Protect akan menawarkan "Tetap install" karena sideload).

Butuh 4 secrets di **Settings → Secrets and variables → Actions**:

| Secret | Isi |
| --- | --- |
| `KEYSTORE` | isi file `amfinder.keystore.jks` dalam base64 (`base64 -w0 amfinder.keystore.jks`) |
| `KEY_ALIAS` | `amfinder` |
| `KEYSTORE_PASSWORD` | password keystore |
| `KEY_PASSWORD` | password kunci |

Catatan:

- Keystore disimpan **di luar repo** (sudah masuk `.gitignore`). Jangan sampai hilang — tanpa dia, rilis berikutnya tidak bisa ditandatangani dengan identitas yang sama.
- Situs `https://amfinder.web.id` sengaja **tidak memuat ajakan unduh APK**. Distribusi APK dilakukan lewat link Tutwuri yang dibagikan di channel WhatsApp, komentar, atau status — bukan dari halaman situs.
- Update situs biasa tidak butuh build ulang APK; WebView selalu memuat URL terbaru. Build ulang hanya saat icon/nama/versi berubah.

### Rilis versi baru (contoh v2.0)

1. Naikkan `versionName` dan `versionCode` di `android/app/build.gradle`. `versionCode` harus selalu lebih besar dari rilis sebelumnya; `versionName` menentukan tag rilis `v<versionName>`. Nilai cadangan di `MainActivity.java` (`getAppVersion` dan `getAppVersionCode`) ikut disamakan.
2. Push perubahan di `android/` otomatis membangun dan menerbitkan rilis. Kalau belum mau build, tulis `[skip ci]` di pesan commit.
3. Saat siap, jalankan **Actions → Build APK → Run workflow**. Rilis `v<versionName>` baru dibuat dan rilis versi lama tidak disentuh. Workflow berhenti kalau rilis dengan versi yang sama sudah ada, kecuali dijalankan manual dengan `overwrite=true`.
4. Unggah APK ke SafelinkU lalu ambil link barunya.
5. Ubah `config/app-update.json` **berurutan**. Config dibaca server langsung dari branch `main` di GitHub (cache ±20 detik), jadi perubahannya aktif hampir seketika:
   - Pertama `latest_version` dan `update_url` ke versi dan link baru. User lama mendapat ajakan update opsional.
   - `minimum_version` terakhir, hanya setelah APK baru benar-benar bisa diunduh. Nilai ini yang mengunci APK lama (force update).
   - `release_notes` boleh berupa satu teks, atau objek per bahasa `{ "id": "...", "en": "...", "zh": "...", "my": "..." }`. Dialog update menampilkan sesuai bahasa yang dipilih user di web; bahasa yang kosong jatuh ke `en`, lalu `id`.

`config/app-update.v2.0.json` adalah bahan siap salin untuk v2.0 dan tidak dibaca aplikasi. Ganti `update_url` di dalamnya dengan link SafelinkU v2.0 sebelum disalin ke `config/app-update.json`.

### Loading screen APK

Saat app dibuka, `VideoView` memutar `android/app/src/main/res/raw/loading.mp4` (loop, senyap) sambil WebView memuat situs, plus garis progres tipis warna aksen di tepi atas yang ngikuti progres unduhan halaman yang asli. Splash baru fade out setelah halaman pertama termuat **dan** video selesai diputar (animasi tidak pernah kepotong; kalau internet lambat video loop), maksimum 10 detik, dan langsung hilang kalau gagal muat.

Video dibuat dengan [Remotion](https://github.com/remotion-dev/remotion) (project di luar repo, komposisi `Loading`, 1080x1920/30fps/5 dtk). Untuk mengganti animasi: render ulang MP4, timpa `android/app/src/main/res/raw/loading.mp4`, push — workflow `Build APK` jalan otomatis.
