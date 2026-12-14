# Analisis APK Alight Motion untuk Akurasi Renderer

Dokumen kerja ini merangkum temuan dari APK Alight Motion `5.0.273.1028425`
(`com.alightcreative.motion`, XAPK arm64-v8a dari APKPure). APK tidak disimpan di
repo; yang dirujuk hanya nama efek, parameter, dan perilaku yang bisa dibaca dari
`assets/effects/*.xml` serta `assets/shaders/*`.

## 1. Ruang koordinat

Shader efek AM tidak memakai satu koordinat saja:

- `acScreenNorm`: koordinat layar 0..1.
- `acLayerNorm`: koordinat 0..1 di dalam kotak layer. Untuk layer yang tidak
  memenuhi layar, ini berbeda jauh dari `acScreenNorm`.
- `acLayerToScreen`: matriks layer-normalized ke screen-normalized.
- `acLayerCenter`, `acLayerSize`, `acScreenSize`, `acPreviewSize`: ukuran dalam
  piksel/unit scene.
- `getTexSize(inputImg.size)`: ukuran tekstur sumber.
- `texture2DCv`: sampling tekstur dengan konvensi warna AM.

Renderer kita sebelumnya memakai `vUv` layar untuk hampir semua efek. Itu salah
untuk efek seperti `tile`, `vignette`, `wipe2`, `mirror`, `stretch2`, `rgbsep`,
`swirl4`, dan `zoomblur3`. Sekarang effect shader menerima `uLayerInv`,
`uLayerMat`, dan `uResolution`, sehingga bisa menghitung `layerNorm()` dan
`layerToScreen()` seperti AM.

## 2. Model alpha

Shader efek AM bekerja pada warna **straight alpha**: RGB dan alpha terpisah,
lalu output `vec4(rgb, a)`. Pipeline kita menyimpan warna **premultiplied**.
Karena itu efek yang diporting harus mengubah input ke straight alpha,
menjalankan rumus AM, lalu mengembalikannya ke premultiplied. Kalau tidak,
hasil efek warna akan meleset pada layer dengan opacity/alpha di bawah 1.

## 3. Format definisi efek

Setiap file `assets/effects/<nama>.xml` berisi:

- `<effect id=... auto-transform=...>`: identitas dan apakah efek mengubah
  transform layer.
- `<params>`: daftar kontrol UI, nilai default, rentang, dan tipe.
- `<shader type="fragment">`: shader GLSL untuk efek raster.
- `<script lang="js">`: animator untuk efek transform (mis. `oscillate3`,
  `swing2`, `randomdisplace`, `shake2`, `pulsate2`, `spin`).

Beberapa efek punya shader sekaligus script (mis. `motionblur4`,
`gaussianblur`), karena script hanya menentukan shader group yang aktif.

## 4. Temuan per efek

### Transform animator

- `oscillate3`: tidak memakai waktu. Magnitudo gelombang berasal dari
  `freq` dan `phase` yang sudah dianimasikan lewat keyframe. Arah memakai
  `angle` dengan basis `(sin(90-angle), cos(90-angle))`; `direction=1`
  menggeser Z, `direction=2` menambah Z dengan fase 0.25.
- `oscillate` (versi lama): memakai waktu ternormalisasi kali durasi layer
  (`t * duration * freq`), bukan waktu global.
- `swing2`: tidak memakai waktu; `m` adalah sinus/triangle dari
  `freq + phase`, lalu sudut ditambah `a1 + (a2-a1)*((m+1)/2)`.
- `swing` (versi lama): sama, tetapi argumennya
  `t * duration * freq + phase`.
- `pulsate2`: tidak memakai waktu; skala adalah interpolasi
  `minsize..maxsize` dari gelombang `freq + phase`.
- `shake2`: `evolution = evolution + freq`; offset X/Y/Z adalah simplex noise
  3D pada `evolution` dan `seed` yang sudah diskalakan. Tidak ada faktor waktu
  eksplisit.
- `randomdisplace`: bukan shader. Ini animator transform yang menambahkan
  simplex noise dari posisi layer, `scatter`, `seed`, dan `evolution`.
- `spin`: script menambahkan nilai `rpm` per frame; UI kemungkinan sudah
  menormalkan satuan derajat per frame.
- `blink2`: script hanya mematikan alpha bila bagian pecahan `freq` > 0.5.

### Raster

- `tile`: memakai `acLayerNorm`, phase sebelum mirror/mod, lalu skala
  `(scale + 4/texSize)`, koreksi aspek X, rotasi, koreksi aspek balik.
- `wavewarp2`: koordinat `acLayerNorm` (atau screen bila `screenSpace`),
  damping berbasis jarak proyeksi, lalu offset sinus.
- `vignette`: memakai `acLayerNorm`, pangkat `roundness+1`, `smoothstep`
  dari `1-feather` ke 1, warna gelap dikuadratkan dan dicampur tint/overlay.
- `wipe2`: proyeksi `acLayerNorm` pada arah `(cos, -sin)`; feather dibagi 100.
- `mirror`: membalik `acLayerNorm`, menambah `offset`, lalu memetakan balik ke
  layar lewat `acLayerToScreen`; punya mode blend dan alpha.
- `stretch2`: skala sumbu X di ruang layer setelah rotasi, lalu dipetakan balik
  ke layar; `contentOnly` mengalikan hasil dengan alpha asli.
- `rgbsep`: offset di ruang layer, masing-masing kanal diambil dari sampel
  rendah/tengah/tinggi sesuai `centerChannel`; `mode` menentukan cara alpha.
- `exposure`, `brightcont2`, `hueshift`, `satvib`: memakai matriks YUV
  `(0.299, 0.587, 0.114; -0.14713, -0.28886, 0.436; 0.615, -0.51499, -0.10001)`
  dan inversnya. `brightcont2` mengubah Y saja.
- `sharpen`: kernel 4 tetangga dengan bobot tengah `1 + 4*strength` dan bobot
  sisi `-strength`, jarak `texel * radius`.
- `lumakey3`: threshold rendah/tinggi diperlebar oleh feather, lalu alpha
  adalah `min(smoothstep rendah, 1 - smoothstep tinggi)`.
- `lift` (Copy Background): sampel latar pada `acScreenNorm`, lalu dicampur
  dengan warna layer sesuai `fill`. Karena itu ia harus tetap melewati bentuk,
  transform, dan opacity layer, bukan menyalin seluruh layar.
- `mask`: shader inti `tex2d_mask` mengalikan warna tujuan dengan alpha layer
  mask. Di XML, layer `blending="mask"` berperan sebagai matte untuk lapisan di
  bawahnya.
- `swirl4`, `zoomblur3`, `spinblur2`, `dblur`, `gaussianblur`, `motionblur4`:
  semuanya memakai pusat/ukuran layer dan `nSamples` adaptif, bukan radius tetap.

### Urutan transform (dari DEX)

`com.alightcreative.app.motion.scene.Transform.getOptiMatrix()` menyusun matriks
lokal dalam urutan:

`T(location) · T(pivot) · R(rotation) · S(scale) · Skew · T(-pivot) · R(orientation) · S(size)`

`preSkew` dipanggil dengan `(skew.y, skew.x)`. Renderer sebelumnya tidak punya
`T(pivot)` sebelum rotasi dan mengabaikan skew. Urutan perkalian
`parentTransform` masih perlu diverifikasi terpisah.

## 5. Perubahan yang sudah diterapkan

- Menambahkan dukungan layer-space ke effect shader (`uLayerInv`, `uLayerMat`,
  `uResolution`).
- Memperbaiki `tile`, `wavewarp2`, `vignette`, `wipe2`, `mirror`, `stretch2`,
  `rgbsep`, `exposure`, `satvib`, `brightcont2`, `hueshift`, `sharpen`, dan
  `lumakey3`.
- Memperbaiki semantik waktu `oscillate3`, `oscillate`, `swing2`, `swing`,
  `pulsate2`, serta `shake2`/`randomdisplace` memakai simplex noise.
- `lift` sekarang menggambar latar melalui geometri layer (shape/text/embed),
  termasuk transform dan opacity.
- `blending="mask"` sekarang benar-benar mengalikan komposisi bawah dengan
  alpha mask, tidak lagi dilewati.
- Menambahkan `lib/am/noise.ts` untuk simplex noise 3D deterministik.

## 6. Yang masih berbeda / belum lengkap

- Permutasi simplex noise AM tidak diketahui, jadi karakter noise mirip tetapi
  belum tentu bit-identik.
- `motionblur*` masih memakai aproksimasi kecepatan; AM memakai
  `acAngularVelocity`, `acPreviewSize`, dan shader group yang dihitung engine.
- `gaussianblur` AM beberapa pass dengan kernel adaptif; implementasi kita
  masih 5-tap.
- Efek 3D (`flip3`, `s3d-*`), teks lanjutan (`textspacing`, `texttransform`),
  dan efek berat seperti `colorhot`, `displacemap3`, `swirl4`, `zoomblur3`
  masih aproksimasi.
- Urutan pivot/skew lokal sudah diambil dari DEX, tetapi urutan perkalian
  `parentTransform` dan `orientation`/`size` belum diverifikasi terhadap data
  runtime AM.
