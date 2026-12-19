# Monitor AM Finder

Halaman `/monitor-givy` membaca `GET /api/givy-live` dari origin yang sama. Semua waktu harian memakai Asia/Jakarta (WIB). Waktu sinkronisasi menunjukkan kapan browser terakhir menerima respons valid. Waktu relatif pada tabel dihitung di server saat itu.

## Tampilan

Screenshot Chromium berikut memakai **data uji lokal** yang disuntikkan melalui Playwright. Angka di gambar tidak mewakili trafik produksi.

[Desktop gelap](monitor/desktop.png) · [Desktop terang](monitor/light.png) · [360 px](monitor/mobile-360.png) · [390 px](monitor/mobile-390.png) · [412 px](monitor/mobile.png) · [Aktivitas mobile](monitor/activity.png) · [Analisis mobile](monitor/analysis.png)

![Ringkasan dan aktivitas dengan data uji](monitor/desktop.png)

## Cara membaca angka

- `Finder.tsx` mencatat kunjungan lewat `/api/v1/event`. Rute `/api/search` dan `/api/find` juga memanggil `recordVisit`. Angka ini tidak mencakup seluruh page view situs. Identitas berbasis hash IP bisa menggabungkan pengguna satu jaringan atau menghitung ulang orang yang berganti IP. Jangan menjumlahkan pengunjung harian sebagai pengguna unik mingguan.
- `active` menghitung identitas dalam lima menit terakhir. Setiap identitas mengikuti platform terakhir. Deteksi APK menggunakan cookie, User-Agent dan heuristik WebView. Tab terbuka tanpa aktivitas bisa keluar dari jendela ini.
- **Puncak pengguna aktif** dihitung setiap kunjungan atau aktivitas tercatat, termasuk saat monitor ditutup. Setiap batang menampilkan jumlah aktif tertinggi dalam jendela berjalan lima menit pada jam WIB tersebut selama periode pilihan. Grafik dibuka pada hari ini. Pilih 7 atau 14 hari untuk membandingkan jam tersibuk selama periode itu. Sentuh, geser atau gunakan tombol panah untuk melihat detail tanpa mengubah angka ringkasan. Tekan Escape untuk menutup detail. Jika sama, waktu pertama yang dipakai. Jam tanpa pengamatan dibiarkan kosong. Rekor sejak pencatatan dimulai tetap tersimpan ketika data harian sudah lewat 14 hari. Tidak ada rekonstruksi puncak sebelum fitur ini aktif.
- `recordCari` mencatat pencarian judul saat proses menghasilkan daftar kandidat. Satu pencarian berhasil jika setidaknya ada satu kandidat. Kandidat video masih perlu dicek untuk memastikan ada preset. Teks menyerupai URL di kolom judul ikut total pencarian tetapi dikecualikan dari kata kunci dan sampel pencarian.
- `recordUrl` menghitung hasil pemeriksaan URL. Rasio keberhasilan = `found / (found + notFound)`. Kesalahan teknis sebelum hasil tersedia tidak ikut pembagi. `presetLinks` menjumlahkan tautan yang dikembalikan, termasuk kemunculan berulang.
- Hari ini masih berlangsung. Nilai kemarin mencakup satu hari kalender penuh. Grafik tidak mengisi hari kosong. Pada API lama, nol pengunjung dalam `week` tidak bisa dibedakan dari hari yang hilang sehingga ditampilkan sebagai celah.
- Peringkat menampilkan delapan kata teratas. Server mempertahankan maksimal 200 entri per hari dan 200 kumulatif. Peringkat tujuh hari menjumlahkan entri yang masih tersedia. Angka sepanjang waktu bisa kurang jika kata pernah terbuang. Tidak ada histori lengkap sebelum pencatatan dimulai.
- Analisis sampel memakai aktivitas terbaru sesuai jenis sebelum filter tabel. Durasi mencakup waktu server sampai kandidat atau sampai pemeriksaan URL selesai. Rata-rata, median dan distribusi mengecualikan durasi kosong. CSV hanya mengandung baris tersaring yang ada di browser, termasuk halaman lain. Perlakukan hasil ekspor sebagai data pribadi.

## Kontrak yang tersedia

Respons sukses HTTP 200 JSON berisi `ok: true` dan field berikut. Semua hitungan berupa bilangan bulat nonnegatif. Lihat `MonitorSnapshot` dan `MonitorDay` di `lib/monitor.ts`.

| Field | Isi dan satuan |
| --- | --- |
| `active` | `{total, browser, app}` dalam lima menit terakhir |
| `today` | `{visitors, searches, found, notFound}` sejak 00.00 WIB. Demi kompatibilitas, API lama memakai nol bila bucket belum ada. UI baru mengutamakan `daily`. |
| `week` | Tujuh `{label: string, count: number, isToday: boolean}` dari hari terlama ke hari ini |
| `daily` | 14 hari berurutan termasuk hari ini. `date` berupa YYYY-MM-DD. `visitors`, `searches`, `found`, `notFound`, `withCandidates`, `presetLinks` masing-masing berupa `number \| null`. |
| `daily[].hourly` | Opsional, 24 entri menurut jam 00–23 WIB. Tiap entri null atau objek dengan `count` (jumlah aktif) dan `at` (waktu Unix dalam milidetik). |
| `record` | Objek puncak tertinggi sejak pencatatan dimulai dengan format yang sama. Tidak ada sebelum aktivitas pertama. |
| `keywordsToday`, `keywordsWeek`, `keywords` | Array `{word: string, count: number}` untuk hari ini, tujuh hari kalender terakhir dan kumulatif |
| `recent` | Terbaru dahulu. `kind` bernilai `cari` atau `url`. `ago`, `title`, `device` dan `source` berupa string. `found` boolean. `presets` adalah jumlah kandidat untuk cari atau jumlah tautan preset untuk URL. `durationMs` bilangan milidetik atau null. `ms` lama adalah **string detik** format id-ID dengan satu desimal atau null. |

`daily`, `kind` dan `durationMs` ditambahkan tanpa menghapus field lama. Jika ketiganya belum tersedia, UI memakai data tujuh hari, prefiks judul, dan detik lama yang dibulatkan. Hari yang belum punya bucket mengembalikan null di `daily`. Jika ada aktivitas lama hari ini, penghitung baru masing-masing tetap null sampai jenis tersebut tercatat sejak awal hari. Tidak perlu mengubah file lama.

Polling otomatis dimulai setiap 5, 15 atau 30 detik setelah permintaan sebelumnya selesai. Batas waktu permintaan 15 detik. Polling berhenti saat tab tersembunyi, offline, atau mode manual. HTTP gagal, JSON yang tidak valid dan timeout mempertahankan snapshot terakhir. Respons API memakai `Cache-Control: private, no-store`.

## Operasional dan akses

Kode halaman dan API belum memeriksa sesi admin. Konfigurasi reverse proxy VPS belum diverifikasi. Nama URL, robots dan noindex tidak membatasi pembaca. Data mencakup teks pencarian dan potongan identitas akun dari tautan. Lindungi kedua rute di semua domain dan batasi akses langsung ke origin sebelum memperluas sampel. Jangan mengirim token admin ke JavaScript. Periksa juga kebijakan skrip pihak ketiga yang diwarisi dari layout global.

Secara default server mengirim maksimal lima aktivitas. Setelah kontrol akses terverifikasi, operator dapat mengatur **AMF_MONITOR_EXTENDED=1** pada proses server untuk mengirim hingga 50 aktivitas yang memang sudah disimpan. Variabel ini tidak menjalankan autentikasi. Hapus variabel untuk kembali ke lima.

Storage saat ini memakai satu proses Node dengan file `data/monitor.json` dan flush tertunda lima detik. Proses paralel bisa saling menimpa. Kesalahan baca saat startup dapat dianggap data kosong dan kesalahan tulis belum diteruskan ke UI. Status terhubung hanya mengukur akses API. Cadangkan file sebelum deploy dan pastikan hak akses serta ruang disk memadai. Jangan masukkan file ini ke Git.

## Pengujian lokal

Jalankan `npm ci`, `node scripts/monitor-check.mjs`, `npm run typecheck`, lalu `npm run build`. Skrip monitor memakai direktori sementara, mencakup pencatatan judul dan URL, data lama, privasi respons, batas sampel, median dan ekspor CSV. Tidak ada dependensi runtime tambahan.

### Pemeriksaan browser pada build lokal

Playwright dan Chromium digunakan terpisah dari dependensi aplikasi. API lokal diuji saat penyimpanan kosong. Untuk skenario lain, respons diganti dalam browser agar fixture tidak masuk ke server atau bundle aplikasi.

- Lebar 320 sampai 1440 piksel, termasuk emulasi sentuhan Pixel 5, tema terang dan gelap serta preferensi pengurangan gerak.
- Data normal, kosong, API versi lama, kata kunci 100 karakter, angka 12 digit dan 50 aktivitas. Periksa lebar dokumen, keterbacaan sumbu dan tampilan saat ukuran berubah.
- Navigasi mobile, tooltip dengan sentuhan dan fokus keyboard, Escape, periode peringkat, hasil URL, filter gabungan, urutan durasi, halaman berikutnya, dan jumlah baris unduhan CSV.
- HTTP 500 dan 503, respons tidak valid, offline, pemulihan, simulasi tab tersembunyi, respons 5,7 detik dengan interval 5 detik serta timeout 15 detik. Pastikan paling banyak satu permintaan aktif dan filter bertahan ketika data lama ditampilkan.

## Prompt OpenCode untuk VPS

Salin blok ini ke OpenCode jika akan menyiapkan akses dan deployment.

```text
Kerjakan rollout monitor AM Finder dari branch main. Baca docs/monitor-givy.md dan cocokkan revisi Git, lokasi aplikasi, cara deploy, proses Node, domain dan reverse proxy aktual. Pertahankan semua perubahan lokal, data dan konfigurasi. Jangan mencetak rahasia, IP, sid, query pengguna, isi file data atau kredensial. Jangan deploy atau mengubah akses produksi tanpa persetujuan operator.

1. Verifikasi apakah kebijakan admin sudah mencakup /monitor-givy dan /api/givy-live untuk semua domain. Siapkan aturan di staging dengan mekanisme autentikasi operator yang ada atau gateway identitas dengan allowlist admin dan HTTPS. Lindungi kedua rute termasuk variasi trailing slash. Pastikan origin hanya menerima akses melalui proxy tepercaya dan CDN tidak menyimpan respons. Jangan memakai token dari query string, NEXT_PUBLIC, localStorage atau kredensial API admin di frontend. Jangan ubah akses ke halaman utama atau API pencarian.
2. Untuk pengguna tanpa sesi, halaman boleh mengarah ke login. API harus mengembalikan JSON {ok:false,error:"unauthorized"} HTTP 401 atau {ok:false,error:"forbidden"} HTTP 403, private, no-store, tanpa data. Admin yang sah mendapat HTTP 200 sesuai MonitorSnapshot. Uji dengan sesi staging yang disediakan operator. Tinjau apakah skrip iklan global bisa dikecualikan khusus halaman monitor.
3. Pastikan satu writer untuk data/monitor.json. Cadangkan file secara privat dan verifikasi backup dapat dipulihkan tanpa menimpa produksi. Pertahankan struktur lama, jangan melakukan backfill nol atau membangun agregat dari recent. Jika menambahkan pelaporan masalah storage, bedakan ENOENT pada instalasi baru dari kegagalan baca file lama. Jangan menimpa file rusak. Kembalikan HTTP 503 JSON {ok:false,error:"monitor_unavailable"} dengan private, no-store ketika snapshot tidak dapat dipercaya, tanpa detail internal. Pencarian publik harus tetap berjalan.
4. Jalankan node scripts/monitor-check.mjs, npm run typecheck dan npm run build di checkout staging. Uji UI dan endpoint dengan data uji, termasuk data lama tanpa daily, kandidat dan tautan preset yang belum lengkap, WIB saat ganti hari, data kosong, putus koneksi dan pemulihan. Verifikasi respons tidak mengandung IP, sid, header atau URL video mentah. Jangan salin data produksi ke fixture.
5. Laporkan diff, hasil uji, konfigurasi yang berubah, risiko dan prosedur rollback sebelum aktivasi. Biarkan AMF_MONITOR_EXTENDED tidak disetel sampai proteksi dikonfirmasi dan operator menginginkan 50 aktivitas. Setelah persetujuan, deploy dengan prosedur VPS yang ada. Verifikasi kedua rute dan cek fungsi publik. Untuk rollback, kembalikan rilis aplikasi sebelumnya, nonaktifkan mode extended dan pertahankan proteksi akses. Jangan pulihkan backup di atas data yang lebih baru tanpa persetujuan.
```
