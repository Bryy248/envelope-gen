# #001 · v1 · Porting ke React TypeScript

> **Nomor:** #001 · **Versi:** v1 · **Status:** Merged (23 Des 2026)  
> **Nama lama:** `Spec porting Envelope Gen ke React TypeScript.md` (label versi di dalam teks, mis. "v2" atau "v5", adalah label lama; lihat [registry](README.md)).  
> **Dokumen hidup yang memuat hasilnya:** tech.md (semua bagian), flow.md (Onboarding, Studio, Bagian), design.md (tidak, lihat #002).

Dec 22, 2026 · @Brian Chang

> **Catatan (Dec 23, 2026):** porting v1 selesai. Perubahan lanjutan (precedent berbasis bentuk, perbaiki metrik gagal, hapus Cities, visualisasi angin dan panas) diatur di `#003 - v1.1 - Fitur lanjutan.md`.

## Ringkasan

Envelope Gen (saat ini file tunggal `Envelope G Alpha – Building Envelope & Facade Studio.html`, ±360 KB, 2.160 baris) dipindahkan ke aplikasi **React + TypeScript** yang berjalan **sepenuhnya di browser**, dengan **semua fitur** versi HTML dan tanpa backend. Semua fitur yang di deck disebut “Pro” langsung tersedia; tidak ada paywall atau feature flag.

Prinsip porting:

1. **Angka tidak boleh berubah.** Rumus fisika dan ML dipindahkan apa adanya; hasilnya diuji terhadap HTML lama (golden test).
2. **Logika dipisah dari tampilan.** Semua perhitungan berada di modul TypeScript murni tanpa React, sehingga bisa diuji dan dipakai ulang.
3. **Tampilan boleh berubah.** Desain visual akan mengikuti referensi yang diberikan kemudian; spec ini hanya mengatur struktur dan perilaku.
4. **UI tidak boleh membeku.** Pekerjaan berat (optimasi, simulasi per jam) dipindah ke Web Worker.

## Ruang lingkup

Cakupannya adalah paritas fitur penuh dengan HTML: semua halaman, overlay, modul ML, dan format ekspor di bagian Inventaris fitur. Data yang sudah tertanam di HTML (28 kota, tabel SNI, material, motif, preset) ikut dipindahkan sebagai file data TypeScript.

**Termasuk**

- Semua perhitungan fisika, ML, dan ekspor berjalan di browser.
- Unggah file pengguna (.epw, .obj, gambar) diproses lokal lewat FileReader.
- Penyimpanan lokal (library varian, pengaturan) di perangkat pengguna.
- Panggilan jaringan yang sudah ada: Overpass API (OpenStreetMap) untuk bangunan sekitar, Google Fonts, dan CDN.

**Tidak termasuk**

- Backend, akun, login, langganan, dan pembayaran.
- Paywall atau pembedaan fitur Gratis/Pro.
- Penulisan format proprietary (.skp, .rfa, .3dm, GDL); HTML lama juga tidak mendukungnya.
- Perubahan rumus atau penambahan fitur baru di luar HTML. Usulan baru dicatat di Pertanyaan terbuka.
- Desain visual final; menunggu referensi desain.

## Stack dan arsitektur

Aplikasi dibangun sebagai situs statis dengan Vite + React + TypeScript; seluruh logika berada di lapisan `core/` yang tidak bergantung pada React.

*Diagram: Semua logika ada di core/, UI hanya mengubah dan membaca state (arsitektur aplikasi · 4 lapisan, tanpa backend)*

+ Antarmuka React (features/, components/) · Onboarding · Design · Performance · Insights · Cities · Library · Compare · Savings · Export
+ Web Worker · NSGA-II, BO, DOE, per jam
+ State (Zustand) · design · result · ui · library
+ Render · Three.js 3D · canvas 2D · SVG
+ core/ — TypeScript murni, tanpa React dan DOM
  + Data & iklim · kota, SNI, EPW
  + Geometri · fasad, kinetic
  + Fisika · OTTV, sDA, PMV
  + ML · GP, NSGA-II, KNN
  + Ekspor · DXF, OBJ, ZIP
+ Penyimpanan & file browser · localStorage · IndexedDB · unggah · unduh
+ Jaringan luar (opsional) · Overpass API (OSM), Google Fonts
+ Antarmuka React (features/, components/) → State (Zustand)
+ State (Zustand) → Web Worker
+ State (Zustand) → Render
+ State (Zustand) → core/ — TypeScript murni, tanpa React dan DOM
+ Web Worker → core/ — TypeScript murni, tanpa React dan DOM
+ core/ — TypeScript murni, tanpa React dan DOM → Penyimpanan & file browser
+ core/ — TypeScript murni, tanpa React dan DOM → Jaringan luar (opsional)

UI hanya mengubah state; state memanggil `core/` langsung untuk perhitungan cepat atau lewat Web Worker untuk perhitungan berat, lalu Render menggambar hasilnya.

| Kebutuhan | Pilihan | Alasan |
| --- | --- | --- |
| Build | Vite | Cepat, menghasilkan file statis, dukungan Web Worker bawaan |
| Bahasa | TypeScript, `strict: true` | Ratusan parameter desain butuh tipe yang jelas |
| UI | React 18+ | Sesuai permintaan |
| State | Zustand | Ringan, cocok untuk banyak parameter yang sering berubah |
| 3D | Three.js (dibungkus manual atau lewat `@react-three/fiber`) | HTML lama memakai Three.js r128 |
| 2D | Canvas 2D dan SVG | Sama seperti HTML |
| Styling | Menunggu referensi desain (mis. Tailwind) | Desain visual menyusul |
| Worker | Web Worker + Comlink | Memanggil fungsi worker seperti fungsi biasa |
| Penyimpanan | `localStorage` + IndexedDB (mis. `idb-keyval`) | Library varian butuh ruang lebih |
| Tes | Vitest, Testing Library, Playwright | Unit, komponen, dan end-to-end |
| Kualitas kode | ESLint, Prettier | Konsistensi |

## Struktur folder dan pemetaan fungsi

Setiap fungsi di HTML lama punya tempat tujuan di salah satu folder berikut. Nama fungsi lama ditulis di tabel supaya pengembang bisa mencarinya di file HTML.

```
src/
  core/            logika murni, tanpa React dan tanpa DOM
    data/          kota, SNI, material, motif, preset, orientasi
    climate/       sun, epw, irradiance
    geometry/      facade, motifs, kinetic, massing, outline, addons, typologies
    physics/       ottv, daylight, comfort, wind, runoff, uhi, carbon, finance, hourly
    ml/            lhs, gp, bo, nsga2, pca, kmeans, knn, gmm, regression, isoforest, surrogate
    image/         segmentasi, analisis mask, pencocokan motif
    export/        dxf, svg, png, pdf, obj, json, csv, zip
  workers/         optimize.worker.ts, hourly.worker.ts
  state/           store desain, hasil, UI, library
  render/          viewport3d (Three.js), elevation2d (canvas), overlay, section, sunpath, siteplan
  features/        satu folder per halaman (design, performance, insights, cities, library, compare, savings, export, onboarding)
  components/      komponen UI bersama (slider, accordion, tab, chart kecil, dialog)
  lib/             util (clamp, rng ber-seed, format angka, storage)
tests/
  golden/          output HTML lama sebagai acuan
```

| Modul tujuan | Fungsi di HTML lama |
| --- | --- |
| `core/data` | konstanta `S` (default), `D` (28 kota), `MOT`, `MAT`, `AZ`, `MON`, `SNI`, `PRE` |
| `core/climate` | `sunPos`, `parseEPW`, `synthHours`, `Qh`, `Qv`, `SFof`, `ghiOf`, `sunInc`, `nearest` |
| `core/geometry` | `build`, `poly`, `inPoly`, `hull`, `motifTemplates`, `buildKin`, `kinPose`, `bladeShape`, `massingFactors`, `warpPoint`, `warpGeom`, `fxPolys`, `structOf`, `framePolys`, `lattice` |
| `core/physics` | `calc`, `ott`, `aseF`, `dgpOf`, `fanger`, `comfortOf`, `uhiOf`, `windField`, `computeRunoff`, `runoffScoreFor`, `selfShade`, `svf`, `hourlyRun`, `kinAnnual`, objek `PH` (per tipologi), `capexTable` |
| `core/ml` | `lhs`, `runDOE`, `mlStdReg`, `ridgeRegress`, `gpFit`, `gpPred`, `chol`, `cholSolve`, `boNext`, `boRun`, `bayesRefine`, `nds`, `nsgaRun`, `pcaRun`, `jacobi`, `kmeansND`, `kmeans1D`, `knnRun`, `gmmFit`, `isoForest`, `surTrain`, `surPredict`, `calFit`, `sensRun` |
| `core/image` | `segmentImage`, `kmeansRGB`, `rgb2lab`, `analyzeMask`, `analyzeImage`, `rankMotifs`, `matchImage`, `imgSim`, `ridgeRefine` |
| `core/export` | `dxfStr`, `svgStr`, `png`, `pdf`, `objStr`, `jsonStr`, `csvStr`, `panelCsv`, `zip`, `crc` |
| `core` (evaluasi) | `evalFull`, `evalCand`, `randCand`, `aestheticOf`, `scoreParams`, `compareAll`, `compareTypes`, `goalBonus` |
| `render/` | `draw2d`, `fx2d`, `draw3d`, `init3`, `kin3dBuild`, `fx3d`, `drawSec`, `drawSun`, `drawMap`, `sitePlanSVG`, `sectionSVG`, `drawDims`, `drawGrid` |
| `features/` | `renderViewTabs`, `perfRows`, `kpi`, `verdict`, `glance`, `buildInsights`, `sparkline`, `brushMount`, `tlMount`, `scheduleRender`, `tourShow`, `showSlide` |

Daftar ini dibuat dari nama fungsi yang ditemukan di file; total ada ±388 fungsi. Fungsi kecil pembantu (format, warna, util) dipindahkan ke `lib/` atau modul pemakainya.

## State dan model data

HTML lama menyimpan semua parameter desain di satu objek global `S` yang diubah langsung oleh event, lalu memanggil `run()` untuk menghitung ulang semuanya. Versi React memecahnya menjadi beberapa store dengan tipe yang jelas.

| Store | Isi | Asal di HTML |
| --- | --- | --- |
| `designStore` | Semua parameter desain (`DesignParams`) | objek `S` |
| `resultStore` | Hasil turunan: geometri `B`, metrik `M`, matahari `SUN` | variabel `B`, `M`, `SUN` |
| `uiStore` | Tampilan aktif (`2d`/`3d` × mode overlay), jam dan bulan desain, mode Simple/Advanced, panel yang terbuka | `S.view`, `S.hr`, `S.mon`, `envgen_mode` |
| `libraryStore` | Varian tersimpan dan pilihan A/B (maks. 4) | `V`, `envgen_lib` |
| `mlStore` | Model yang sudah dilatih dan hasil analisis (hanya di memori) | `PAR`, objek ML lain |
| `historyStore` | Undo/redo untuk brush dan edit panel | `pushUndo`, `brushUndo`, `brushRedo` |

**`DesignParams`** dibagi ke dalam sub-tipe agar mudah dirawat. Nama properti lama dipertahankan sebagai komentar supaya pemetaannya bisa dilacak.

| Sub-tipe | Properti utama (nama lama) |
| --- | --- |
| `Site` | `lat`, `lon`, `az`, `sfsrc`, `epw`, konteks `c1*`, `c2*`, `wauto`, `wd`, `ws` |
| `Geometry` | `w`, `h`, `wwr`, `polyN`, outline, `rot`, `rsc`, `rmv`, `fold` |
| `Massing` | `bow`, `taper`, `twist`, `shear`, `setback`, `setbackFloor`, `chamfer`, `wave`, `waveFreq` |
| `Facade` | `ftype` (8 tipologi), `motif`, `open`, `depth`, `angle`, `thick`, `mod`, `asp`, `sz`, `gv`, `cl`, `seed`, `gdir`, `gstr` |
| `Kinetic` | `kc`, `kr`, `kdepth`, `kskew`, `kround`, `kaper`, `kang`, `kmode`, `kadapt`, `kdl`, `kcl`, `kactc` |
| `Typology` | parameter khusus DSF, BIPV, origami, green wall, egg-crate, ETFE (mis. `dsfW`, `dsfTop`, `dsfBot`, `dsfVent`, `egDepth`) |
| `Material` | `mat`, `alb`, `mat2`, `msplit`, `msplitDir` |
| `AddOns` | `fin`, `finD`, `oh`, `pl` |
| `Image` | `img`, `imginv`, `segk`, `imgw` |
| `Performance` | `hourly`, `tset`, `occS`, `occE`, `fd`, `disc`, `life`, `tar`, `emb`, `aes` |
| `PanelOverrides` | `ov` (rotasi, skala, geser, lipat per panel), `sel` |

Aturan alur data:

1. UI hanya mengubah `designStore`.
2. Perubahan memicu perhitungan ulang (`recompute`), dengan debounce untuk slider.
3. Perhitungan cepat (model OTTV instan) berjalan di thread utama; perhitungan per jam dan optimasi berjalan di worker.
4. Komponen membaca hasil dari `resultStore`, tidak pernah menghitung sendiri.

## Inventaris fitur

Aplikasi terdiri dari layar pembuka dan delapan bagian yang di HTML lama dijangkau lewat navigasi lompat: Design, Performance, Insights, Cities, Library, Compare, Savings table, dan Export. Di React, setiap bagian menjadi satu folder di `features/`; mau satu halaman panjang atau tab terpisah ditentukan oleh referensi desain.

### Onboarding

- Intro animasi empat langkah (Pick a type → Auto-design to a goal → Explore 10 layers → Tune & export), bisa dijeda.
- Tur 60 detik, hanya muncul sekali (`envgen_tour`).
- Enam jalur awal: Quickstart, Manual control, Precedent input, Compare presets, Site-first, Import design.
- **Precedent input** (fitur baru, tidak ada di HTML yang masih berlabel “soon”): klik kartu → pilih foto referensi → studio terbuka di bagian Design → foto dimuat, disegmentasi k-means, lalu job `matchImage` di worker mencocokkan motif dan material ke foto (alur yang sama dengan Image input → *Generate model from image*). Panel yang tampil hanya Quick start dan Motif library (terbuka otomatis, tetap tampil di mode Simple). Pencocokan berbasis pola dan warna fasad; bentuk massa bangunan dari foto tidak dikenali, jadi tipe fasad dan geometri tetap dari preset aktif. Fisika tidak berubah, golden test tetap berlaku.
- Bantuan “How do I…?” berisi 10 tautan yang melompat ke bagian terkait.
- Mode **Simple/Advanced** (disimpan di `envgen_mode`) untuk menyembunyikan panel ahli.

### Design

| Kelompok | Fitur |
| --- | --- |
| Quick start | 5 preset (West shield, Clean grid, Organic, Louvers, Kinetic louvers) + tombol Optimize for performance |
| Location & climate | Input lat/long, pilih dari 28 kota, klik peta grid, unggah .epw, sumber faktor matahari (otomatis/SNI Jakarta), arah hadap 8 orientasi |
| Base model | Gambar outline (Rectangle, Trapezoid, L-shape, Pentagon, snap 0,5 m, undo), impor .obj (proyeksi depan/samping/atas → convex hull) |
| Parametric massing | Bow, taper, twist, shear, setback, chamfer, wave; tombol acak yang mempertimbangkan performa; reset |
| Facade type | 8 tipologi: perforated, kinetic louvers, double-skin (DSF), BIPV, origami, green wall, egg-crate, ETFE, masing-masing dengan parameternya |
| Kinetic | Bentuk bilah (ikut motif atau persegi), aturan sudut (global, cluster k-means, adaptif per jam), animasi sehari, fit parameter, bandingkan perforated vs kinetic |
| Motif library | 12 motif (square, circle, hexagon, diamond, leaf, cross, vertical slot, horizontal slot, Voronoi, folded, kinetic, mixed) |
| Image input | Unggah foto/sketsa → segmentasi k-means → model fasad; re-match, invert, jumlah cluster |
| Variation | Acak seed, gradien densitas (uniform, kanan, kiri, atas, bawah) |
| Panel transforms | Klik panel di Elevation untuk rotasi, skala, geser, lipat; brush dengan undo/redo; reset panel/semua |
| Add-ons & context | Sirip, overhang, planter; dua blok bangunan tetangga (memberi bayangan dan memblok matahari); impor bangunan sekitar dari OpenStreetMap |
| Material | 7 material (aluminium anodized, baja galvanis, terracotta, HDPE daur ulang, kayu, GFRC putih, aluminium perunggu), material kedua dengan pembagian kiri/kanan atau atas/bawah |
| Room & daylight, Wind | Kedalaman ruang, angin otomatis dari lokasi atau manual |
| Performance settings | Model detail per jam (8.760 jam) sebagai alternatif model OTTV instan |
| Viewport | 2D dan 3D, mode Elevation, Heat, Wind, Runoff + 8 lapisan tambahan (Daylight, Glare, Sky view, Sun hours, Surface temp, Wind load, Carbon, Worst issue); tampilan 2D+3D berdampingan |
| Pendukung | Penampang daylight 2D, sun path per jam, site plan, dimensi, grid, preset kamera, timeline |

### Performance

- Ringkasan “glance” dengan lampu lalu lintas per metrik dan vonis (`verdict`).
- KPI dan tabel performa: OTTV, pengurangan beban, sDA, ASE, DGP, PMV/PPD, UHI, beban angin, runoff, biaya, net, kWh, karbon.
- Auto-design ke tujuan (pendinginan, daylight, biaya) dan optimasi per metrik.
- Grafik Pareto (sampel acak, pilih titik, terapkan ke desain).
- Evaluasi satu fasad atau keempat sisi bangunan; pemilihan spesifikasi kaca.

### Insights

Panel classical ML: regresi terstandar dan sensitivitas, Gaussian process + Bayesian optimization, PCA, k-means, NSGA-II, KNN, Gaussian mixture, isolation forest, surrogate dengan perbandingan ke fisika, kalibrasi, dan kartu insight otomatis. Model dilatih di browser dan hanya disimpan di memori.

### Cities

Grafik lokasi vs pengurangan energi untuk desain dan orientasi saat ini di 28 kota. Klik kota untuk memindahkan proyek ke sana.

### Library dan Compare

- Simpan varian (tanpa gambar) ke penyimpanan lokal; buka kembali.
- Matriks perbandingan A/B hingga 4 varian, termasuk skor estetika.
- Compare presets: auto-design kedelapan tipologi sekaligus lalu diurutkan.

### Savings table

Rincian penghematan dibanding baseline kaca polos, dengan asumsi COP 3,2, US$0,12/kWh, 0,8 kg CO₂/kWh, lampu 10 W/m² selama 2.500 jam. Bisa diekspor ke CSV.

### Export

PNG, PDF vektor, SVG, JSON untuk Grasshopper, DXF (zip), OBJ (zip), dan semua format sekaligus (zip). Ada juga dialog DXF lembar potong CNC/laser (mm) dengan tombol salin.

## Mesin fisika

Mesin fisika adalah acuan semua angka di aplikasi; ML hanya mempercepat pencarian. Fungsinya dipindahkan **tanpa mengubah rumus atau konstanta**, hanya diberi tipe dan dipecah per file.

| Modul | Menghitung | Fungsi lama | Input penting |
| --- | --- | --- | --- |
| `climate/sun.ts` | Posisi matahari per jam, lintasan matahari | `sunPos`, `sunSamples` | lat, lon, hari, jam |
| `climate/epw.ts` | Membaca file cuaca .epw (8.760 jam) dan data sintetis bila tidak ada EPW | `parseEPW`, `synthHours` | file .epw |
| `climate/irradiance.ts` | Radiasi vertikal per orientasi, faktor matahari (SF) | `Qh`, `Qv`, `SFof`, `ghiOf`, `sunInc` | lat, azimut, GHI kota, blok konteks |
| `physics/ottv.ts` | OTTV dan pengurangan beban; inti perhitungan per tipologi | `calc`, `ott`, objek `PH` | SF, WWR, material, motif, add-on, massing |
| `physics/daylight.ts` | sDA, ASE, silau DGP, penampang kedalaman ruang | `aseF`, `dgpOf`, `dgp2`, `drawSec` (bagian hitung) | geometri, kedalaman ruang |
| `physics/comfort.ts` | Kenyamanan termal PMV/PPD (Fanger) | `fanger`, `comfortOf` | suhu, kelembapan, angin |
| `physics/wind.ts` | Medan angin dan beban angin, diskon dari massing | `windField`, `autoWind`, `massingFactors` | kecepatan dan arah angin, massing |
| `physics/runoff.ts` | Limpasan air hujan (khususnya green wall) | `computeRunoff`, `runoffVal`, `runoffScoreFor` | tipologi, LAI |
| `physics/microclimate.ts` | UHI, sky view factor, bayangan sendiri, jam matahari | `uhiOf`, `svf`, `selfShade`, `shade`, `blocked` | geometri, konteks |
| `physics/hourly.ts` | Simulasi neraca panas satu zona 8.760 jam + iluminasi per jam (mode detail) | `hourlyRun` | EPW, `tset`, jam okupansi |
| `physics/kinetic.ts` | Sudut bilah per jam, performa tahunan kinetic | `kinAnnual`, `kinHour`, `kinGlobal`, `kinGradT` | parameter kinetic, matahari |
| `physics/finance.ts` | Biaya (CapEx), penghematan kWh, karbon, NPV, payback | `capexTable`, `perfRows` (bagian hitung) | COP, tarif, emisi, umur |
| `physics/aesthetic.ts` | Skor estetika (fraktal, entropi) | `aestheticOf` | pola panel |

Ketentuan:

1. Semua fungsi di `core/` adalah **fungsi murni**: input berupa parameter bertipe, output berupa objek hasil. Tidak membaca DOM atau variabel global.
2. Fungsi lama yang menulis ke variabel global (`B`, `M`, `KSTRIDE`, serta `evalFull` yang menyalin dan mengembalikan `S`) diubah agar menerima argumen.
3. Bilangan acak memakai generator ber-seed yang sama dengan HTML, supaya hasil bisa diulang.
4. Asumsi finansial (COP 3,2, US$0,12/kWh, 0,8 kg CO₂/kWh, 10 W/m² × 2.500 jam) dijadikan konstanta bernama, bukan angka tersebar.

## Modul machine learning

Semua ML adalah classical ML yang ditulis sendiri tanpa library, dilatih di browser dari hasil mesin fisika, dan hanya disimpan di memori. Porting mempertahankan implementasi sendiri ini; library seperti mljs **tidak** dipakai supaya hasilnya sama persis.

| Modul | Fungsi di aplikasi | Fungsi lama | Jalan di |
| --- | --- | --- | --- |
| `ml/lhs.ts` | Sampling desain awal (design of experiments) | `lhs`, `runDOE` | worker |
| `ml/regression.ts` | Regresi terstandar, ridge, sensitivitas parameter | `mlStdReg`, `ridgeRegress`, `sensRun`, `mlCorr` | thread utama |
| `ml/gp.ts` | Gaussian process (kernel RBF, Cholesky) | `gpFit`, `gpPred`, `chol`, `cholSolve`, `rbfK` | worker |
| `ml/bo.ts` | Bayesian optimization (expected improvement) | `boNext`, `boRun`, `bayesRefine`, `mkCands` | worker |
| `ml/nsga2.ts` | Optimasi multi-tujuan, Pareto front | `nds`, `nsgaRun`, `nsBest`, `nsPick`, `nsApply` | worker |
| `ml/pca.ts` | Reduksi dimensi untuk plot varian | `pcaRun`, `jacobi`, `pcaItems` | thread utama |
| `ml/kmeans.ts` | Clustering desain dan cluster bilah kinetic | `kmeansND`, `kmeans1D` | thread utama |
| `ml/knn.ts` | Desain terdekat/termirip | `knnRun`, `curFeat` | thread utama |
| `ml/gmm.ts` | Gaussian mixture untuk pola atau tekstur | `gmmFit`, `gmmRun`, `gmmApply`, `texFeat` | thread utama |
| `ml/isoforest.ts` | Deteksi desain anomali | `isoForest`, `outRun` | thread utama |
| `ml/surrogate.ts` | Model pengganti cepat + perbandingan dengan fisika, LOO-RMSE | `surTrain`, `surPredict`, `surCompare`, `fastPreview` | worker |
| `ml/calibrate.ts` | Kalibrasi model terhadap data | `calFit` | thread utama |
| `ml/insights.ts` | Kartu insight otomatis dari hasil di atas | `buildInsights`, `insight`, `insRefresh` | thread utama |
| `image/segment.ts` | Segmentasi gambar k-means (kecerahan dan warna Lab) | `segmentImage`, `kmeansRGB`, `rgb2lab` | worker |

Ketentuan:

1. Fungsi ML menerima fungsi evaluasi (`evaluate(params) → metrics`) sebagai argumen, tidak memanggil `evalFull` global.
2. Proses panjang (BO, NSGA-II, DOE, surrogate) melaporkan progres ke UI dan bisa dibatalkan.
3. Seed acak bisa diatur; seed yang sama menghasilkan output yang sama.
4. Deck menyebut 8 modul ML, sedangkan aplikasi memiliki lebih banyak (GMM, isolation forest, kalibrasi). Semuanya ikut di-porting.

## Ekspor file

Semua ekspor dibuat di browser dan diunduh lewat `Blob` + tautan unduh. HTML lama menulis setiap format secara manual, termasuk ZIP (dengan CRC32 sendiri); versi React mempertahankan penulis ini agar isi file identik.

| Format | Isi | Fungsi lama | Catatan |
| --- | --- | --- | --- |
| PNG | Gambar garis motif dan geometri | `png` | Dari canvas elevation |
| PDF | Garis vektor | `pdf` | Ditulis manual, tanpa library |
| SVG | Garis vektor | `svgStr` |  |
| JSON | Parameter dan geometri untuk Grasshopper | `jsonStr` |  |
| DXF | Layout panel 4-layer (mm) untuk CNC/laser | `dxfStr` | Dibungkus ZIP; juga tampil di dialog dengan tombol salin |
| OBJ | Mesh 3D | `objStr` | Dibungkus ZIP |
| CSV | Tabel penghematan dan data per panel | `csvStr`, `panelCsv` |  |
| ZIP | Semua format sekaligus | `zip`, `crc` |  |

Ketentuan:

1. Geometri ekspor memakai pola panel yang **tidak dilengkungkan** oleh massing (pola bentangan untuk fabrikasi), sama seperti HTML.
2. DXF dan OBJ di HTML dibungkus ZIP karena batasan viewer lama. Di aplikasi baru keduanya boleh diunduh langsung, dengan opsi ZIP tetap ada.
3. Format proprietary (.skp, .rfa, .3dm, GDL) tetap tidak didukung; pengguna diarahkan ke DXF, OBJ, atau JSON.
4. Nama file mengikuti pola `envelope-gen_<tipologi>_<kota>_<tanggal>.<ext>`.

## Mode Simple dan Advanced

Semua fitur, termasuk yang di deck disebut Pro (ekspor DXF/OBJ, optimasi penuh, laporan tanpa watermark), tersedia untuk semua pengguna. Tidak ada feature flag, paywall, atau watermark.

Satu-satunya pembedaan tampilan adalah mode yang sudah ada di HTML:

- **Simple** (default): panel ahli disembunyikan supaya pemula tidak kewalahan.
- **Advanced**: semua panel terlihat.
- Pilihan disimpan di penyimpanan lokal (`envgen_mode`) dan tidak membatasi fitur apa pun; hanya mengatur apa yang ditampilkan.

## Penyimpanan, performa, dan Web Worker

### Penyimpanan lokal

HTML lama memakai lima kunci `localStorage`. Kuncinya dipertahankan agar data pengguna lama tetap terbaca, lalu library dipindah ke IndexedDB karena lebih lega.

| Kunci lama | Isi | Tujuan baru |
| --- | --- | --- |
| `envgen_lib` | Library varian (tanpa gambar) | IndexedDB, migrasi otomatis dari kunci lama saat pertama dibuka |
| `envgen_mode` | Mode Simple/Advanced | `localStorage` |
| `envgen_xt` | Pengaturan tambahan | `localStorage` |
| `envgen_base` | Model dasar (outline) | `localStorage` |
| `envgen_tour` | Tur sudah ditonton | `localStorage` |

Semua akses penyimpanan dibungkus `try/catch`; jika penyimpanan diblokir browser, aplikasi tetap berjalan tanpa menyimpan. Ada juga ekspor/impor library sebagai file JSON agar varian bisa dipindah antar perangkat.

### Performa

- **Thread utama:** model OTTV instan, render 2D/3D, dan ML ringan (regresi, PCA, k-means, KNN).
- **Web Worker:** simulasi per jam 8.760 jam, NSGA-II, Bayesian optimization, DOE/LHS, surrogate, Pareto sampling, Compare presets, segmentasi gambar.
- Pekerjaan worker mengirim progres (persen) dan bisa dibatalkan.
- Slider memakai debounce ±100 ms sebelum menghitung ulang.
- Objek Three.js (geometri, material) dibuang (`dispose`) saat model dibangun ulang, seperti di HTML.
- Animasi (kinetic sehari, tur, intro) memakai `requestAnimationFrame` dan berhenti saat komponen ditutup.
- Target: interaksi slider terasa langsung (< 100 ms) untuk model instan pada laptop kelas menengah.

## Testing dan kriteria penerimaan

Porting dianggap selesai bila angka di React sama dengan HTML lama dan semua fitur di Inventaris berjalan.

### Golden test

1. Jalankan HTML lama di browser headless (Playwright) dengan sekumpulan skenario tetap, lalu simpan outputnya sebagai file JSON di `tests/golden/`.
2. Skenario minimal: 5 preset × 8 tipologi × 3 kota (Jakarta, Surabaya, Dubai) × 4 orientasi (U, T, S, B), plus studi kasus deck (fasad Barat Jakarta, WWR 55%).
3. Jalankan fungsi `core/` versi TypeScript dengan input yang sama dan bandingkan.
4. Toleransi: selisih relatif ≤ 1e-9 untuk fisika deterministik; ML dengan seed yang sama harus identik.
5. Ekspor DXF, OBJ, SVG, JSON, dan CSV dibandingkan per byte untuk desain yang sama.

### Tes lain

- **Unit test** (Vitest) untuk setiap fungsi `core/`, termasuk kasus tepi (WWR 0 dan 100, outline tidak valid, EPW rusak).
- **Tes komponen** (Testing Library) untuk alur utama: pilih preset, ubah slider, simpan varian, ekspor.
- **Tes end-to-end** (Playwright) di Chrome, Edge, Firefox, dan Safari.
- **Tes worker**: optimasi bisa dibatalkan, progres naik, UI tidak membeku.

### Kriteria penerimaan

- [ ] Semua golden test lolos.
- [ ] Semua fitur di bagian Inventaris fitur berfungsi seperti di HTML.
- [ ] Tidak ada error di console pada alur utama.
- [ ] `tsc --noEmit` dengan `strict: true` lolos tanpa `any` di `core/`.
- [ ] File ekspor bisa dibuka di AutoCAD/Rhino (DXF), Rhino/Blender (OBJ), dan Grasshopper (JSON).
- [ ] Aplikasi berjalan tanpa backend setelah di-build menjadi file statis.

## Milestone pengerjaan

Pengerjaan dibagi enam fase; logika dipindahkan dan diuji lebih dulu, UI dibangun setelah angkanya terbukti sama.

*Diagram: Tiga gerbang memastikan angka tidak berubah sebelum UI selesai (milestone pengerjaan · 6 fase, 3 gerbang)*

+ 1
+ Persiapan · Repo, Vite + TS strict, rekam output HTML lama sebagai golden test
+ 2
+ Core: data, iklim, geometri, fisika · 28 kota, SNI, EPW, sun path, 8 tipologi, OTTV, daylight, kenyamanan, angin, per jam
+ Gerbang: golden test fisika lolos
+ 3
+ Core: ML, gambar, ekspor · LHS, GP, BO, NSGA-II, PCA, k-means, KNN, GMM, isolation forest, surrogate; DXF, OBJ, PDF, ZIP
+ Gerbang: golden test ML dan file ekspor lolos
+ 4
+ State dan render · Store Zustand, viewport 2D/3D, 12 mode overlay, penampang, sun path, site plan
+ 5
+ Halaman fitur, worker, penyimpanan · 8 bagian + onboarding, Web Worker dengan progres dan batal, IndexedDB, mode Simple/Advanced
+ Gerbang: paritas fitur dengan HTML
+ 6
+ Desain dan rilis · Terapkan referensi desain, tes lintas browser, build statis, deploy

Fase 4 dan 5 bisa berjalan paralel dengan fase 3 bila ada lebih dari satu pengembang. Desain visual (fase 6) bisa dimulai kapan saja setelah referensi desain diterima, karena tidak bergantung pada `core/`. Durasi tiap fase belum ditentukan.

## Pertanyaan terbuka

- [ ] **Referensi desain:** halaman panjang dengan navigasi lompat seperti HTML, atau tab/halaman terpisah?
- [ ] **Bahasa antarmuka:** HTML berbahasa Inggris. Tetap Inggris, Indonesia, atau dua bahasa (i18n)?
- [ ] **Nama produk:** “Envelope Gen” (deck) atau “Envelope G Alpha” (HTML)?
- [x] **Precedent input:** di HTML masih berlabel “soon”. Awalnya diputuskan tetap “soon”; kemudian diaktifkan dengan memakai ulang pencocokan gambar (lihat Onboarding).
- [ ] **Overpass API:** satu-satunya panggilan jaringan untuk data. Perlu cadangan jika API lambat atau mati?
- [ ] **Three.js:** tetap r128 seperti HTML (paling aman untuk golden test), atau naik ke versi terbaru setelah paritas tercapai?
- [ ] **Satuan mata uang:** Savings table memakai US$0,12/kWh. Tambahkan pilihan Rupiah (tarif PLN)?
- [ ] **Deploy:** Vercel, Netlify, atau GitHub Pages? (tidak memengaruhi kode karena hasilnya file statis)
- [ ] **PWA/offline:** perlu bisa dipasang dan dipakai tanpa internet?
- [ ] **Bug atau perilaku aneh di HTML:** jika ditemukan saat porting, disalin apa adanya (paritas) atau diperbaiki (angka berubah)? Usulan: salin dulu, catat, perbaiki setelah golden test lolos.
