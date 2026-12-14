# Alight Motion Preset Format & Frequency Notes (v1 Scope)

Catatan riset format preset Alight Motion (AM) dari 42 sampel preset nyata (`5mb` + `xml`) untuk perancangan parser & renderer WebGL2 pada `/demo-nav`.

## 1. Sumber & Format Paket

1. **Tipe `5MB` (`alight.link` / `alightcreative.com/am/share/u/<uid>/p/<pid>`)**
   - Link pendek `alight.link` di-redirect ke `https://alightcreative.com/am/share/u/<uid>/p/<pid>`.
   - Paket proyek berada di Firebase Storage: `https://firebasestorage.googleapis.com/v0/b/alight-creative.appspot.com/o/share%2Fu%2F<uid>%2Fp%2F<pid>%2Fprojectfiles.zip?alt=media`.
   - Isi ZIP: satu file XML `<uuid>.xml` (format `<scene>`), `manifest.txt` (mapping SHA-1 ke nama file aset), dan aset media (`*.png`, `*.jpg`, `*.mp3`, `*.m4a`, dll) yang direferensikan dengan skema `amproj:<namafile>`.
2. **Tipe `XML` (Google Drive / file host)**
   - Langsung berupa file `.xml` (atau `.zip`/`.ampreset` berisi `.xml`) dengan struktur `<scene>` yang sama.
   - Aset foto pada XML umumnya memakai skema lokal pembuat (`content://...`) sehingga menjadi slot media kosong yang diisi foto/video pengguna.

## 2. Struktur `<scene>` & Parameter Utama

- **Scene root**: `width`, `height`, `fps` (umumnya `60` atau `30`), `totalTime` (ms), `bgcolor` (`#AARRGGBB`), `title`.
- **Top-level children**:
  - `<media>` (manifest aset proyek)
  - `<bookmark>` (penanda beat/waktu)
  - `<shape>` (1.937x pada 42 preset): `s=".rect" | ".roundrect" | ".circle" | ...`, `fillType="media" | "color" | "gradient" | "intrinsic" | "none"`, `fillImage`, `mediaFillMode="fill" | "fit"`, `startTime`, `endTime`, `parent`, `blending`.
  - `<text>` (241x): teks dengan `font`, `size`, `color`, `align`, `<content>`.
  - `<nullobj>` (48x): parent transform (kamera/shake/group).
  - `<embedScene>` (253x): sub-komposisi bersarang (`<scene>` di dalam `<embedScene>`).
  - `<audio>` (26x): trek audio (`src`, `startTime`, `endTime`, `inTime`, `gain`).
- **Transform & Keyframe**:
  - `<transform>` memuat `<location>` (`vec3`: `x,y,z`), `<scale>` (`vec2`: `sx,sy`), `<rotation>` (`float` derajat), `<opacity>` (`float` 0..1), `<pivot>` (`vec2`), `<skew>` (`vec2`).
  - `<kf t="<norm 0..1>" v="..." e="<easing>" />`: waktu `t` ternormalisasi terhadap durasi layer `(timeMs - startTime) / (endTime - startTime)`.
  - Easing: `cubicBezier x1 y1 x2 y2` (8.093x), `reverse` (216x), `elastic` (138x), `step` (8x), `cyclic` (2x), serta interpolasi linear default saat `e` tidak diset.

## 3. Tabel Frekuensi dari 42 Preset Sampel

### Rasio & FPS
| Rasio (`width x height`) | Jumlah Preset |
|---|---|
| `1080x1920` (9:16) | 30 / 42 |
| `720x1280` (9:16) | 6 / 42 |
| `1080x1080` (1:1) | 2 / 42 |
| Lainnya (`1080x1350`, `1440x1800`, `1920x1080`, `1440x1080`) | 4 / 42 |

FPS: `60 fps` (25/42), `30 fps` (17/42).

### Blend Mode (`blending`)
| Blend Mode | Kemunculan |
|---|---|
| `mask` | 203x |
| `screen` | 186x |
| `linear-dodge` (Add) | 30x |
| `lighter-color` | 13x |
| `exclude` / `multiply` | 8x / 8x |
| `overlay` | 7x |
| `subtract` / `lighten` | 4x / 4x |
| `diff` / `soft-light` / `darken` / `color-dodge` | 1–2x |

### Top Efek (`<effect id="...">`)
| Efek | Preset | Total Layer | Dukungan v1 |
|---|---|---|---|
| `com.alightcreative.effects.exposure` | 30 / 42 | 280x | Didukung (shader) |
| `com.alightcreative.effects.lift` (Copy Background) | 29 / 42 | 308x | Didukung (FBO copy) |
| `com.alightcreative.effects.satvib` | 28 / 42 | 69x | Didukung (shader) |
| `com.alightcreative.effects.tile` | 27 / 42 | 669x | Didukung (shader mirror/tile/phase/angle) |
| `com.alightcreative.effects.wavewarp2` | 26 / 42 | 509x | Didukung (shader) |
| `com.alightcreative.effects.oscillate3` / `oscillate` | 26 / 42 | 682x | Didukung (transform offset) |
| `com.alightcreative.effects.motionblur4` / `3` / `2` | 23+ / 42 | 630x | Didukung (directional/velocity blur approx) |
| `com.alightcreative.effects.swing2` / `swing` | 23 / 42 | 192x | Didukung (transform rotation) |
| `com.alightcreative.effects.gaussianblur` | 22 / 42 | 159x | Didukung (2-pass separable blur) |
| `com.alightcreative.effects.sharpen` | 20 / 42 | 33x | Didukung (unsharp shader) |
| `com.alightcreative.effects.fade` | 15 / 42 | 121x | Didukung (in/out alpha) |
| `com.alightcreative.effects.circularripple2` | 13 / 42 | 145x | Didukung (shader) |
| `com.alightcreative.effects.blink2` | 12 / 42 | 39x | Didukung (alpha pulse) |
| `com.alightcreative.effects.randomdisplace` | 12 / 42 | 79x | Didukung (noise displace shader) |
| `com.alightcreative.effects.mirror` | 11 / 42 | 109x | Didukung (shader) |
| `com.alightcreative.effects.rgbsep` | 11 / 42 | 23x | Didukung (chromatic aberration shader) |
| `com.alightcreative.gradientoverlay2` | 11 / 42 | 13x | Didukung (shader) |
| `com.alightcreative.effects.wipe2` | 10 / 42 | 110x | Didukung (alpha wipe shader) |
| `com.alightcreative.effects.vignette` | 9 / 42 | 47x | Didukung (shader) |
| `com.alightcreative.effects.hueshift` | 8 / 42 | 16x | Didukung (shader) |
| `com.alightcreative.effects.brightcont2` | 7 / 42 | 10x | Didukung (shader) |
| `com.alightcreative.effects.flip3` | 8 / 42 | 19x | Didukung (3D rotation/flip approx) |
| `com.alightcreative.effects.transform` | 8 / 42 | 19x | Didukung (extra offset/scale/angle) |
| Efek lain (`texttransform`, `lumakey3`, `chromakey`, `displacemap3`, dll) | <= 11 / 42 | - | Peringatan eksplisit di UI |

## 4. Cakupan Versi 1 & Kebijakan Fallback

- **Didukung penuh**: `<shape>` (`.rect`, `.roundrect`, `.circle`), `<text>`, `<nullobj>`, `<embedScene>` (rekursif ke offscreen FBO), `<audio>`, parent-child hierarchy, semua transform keyframe + easing (`cubicBezier`, `elastic`, `step`, `reverse`, `linear`), blend mode umum (`normal`, `screen`, `linear-dodge`/`add`, `multiply`, `overlay`, `lighten`, `darken`, `mask`), dan 23 keluarga efek teratas di atas.
- **Efek/fitur belum didukung**: Tidak diabaikan diam-diam; parser mengumpulkan daftar ID efek yang tidak didukung (`unsupportedEffects`) dan UI menampilkannya secara eksplisit kepada pengguna sebagai peringatan.
