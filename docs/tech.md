# Tech: stack dan arsitektur Envelope Gen

Dokumen hidup. Isinya kondisi kode **sekarang**, bukan rencana. Setiap bagian menyebut spec asalnya; daftar spec ada
di [specs/README.md](specs/README.md). Diperbarui saat instruksi **merge change** (lihat [../AGENTS.md](../AGENTS.md)).

Terakhir diperbarui: 2 Jan 2027 (sampai spec #016; #013 dan #014 sebagian, lihat "Aplikasi iOS").

## Ringkasan

Envelope Gen adalah studio fasad dan selubung bangunan yang berjalan **sepenuhnya di browser**: fisika, classical ML,
CFD, impor/ekspor file, dan penyimpanan. Tidak ada backend, akun, atau feature flag. Aplikasi ini porting dari file
tunggal `legacy/Envelope G Alpha – Building Envelope & Facade Studio.html` ke React + TypeScript, dengan angka yang
dijaga sama persis lewat golden test. Sumber: #001.

## Lokasi

| Path (dari root repo) | Isi |
| --- | --- |
| `envelope-gen/` | Aplikasi (Vite). Semua perintah `npm` dijalankan di sini. |
| `envelope-gen/BUGS.md` | Perilaku aneh HTML lama yang **sengaja disalin** demi paritas, beserta usulan perbaikannya. |
| `legacy/` | HTML lama, acuan golden test (`tests/golden/record.mjs` membacanya). Jangan diubah. |
| `envelope-gen/public/hdri/` | Tiga HDRI CC0 1K (Poly Haven) untuk mood render 3D, dimuat malas; sumber di `SOURCES.md` (#007). |
| `docs/` | Dokumen ini, `flow.md`, `design.md`, dan `specs/`. |
| `envelope-gen/src/bridge/`, `envelope-gen/scripts/` | Mesin untuk iOS: protokol JSON, perekam Canvas, skrip `build:engine` dan `ios:fixture` (#013). |
| `ios/` | App iOS SwiftUI (XcodeGen `project.yml`); lihat "Aplikasi iOS" (#013, #014). |

## Stack

| Kebutuhan | Pilihan (versi terkunci di `package.json`) | Catatan |
| --- | --- | --- |
| Build | Vite 6.4, `@vitejs/plugin-react` 4.7 | Output statis di `dist/`; worker format ES; chunk terpisah `three` dan `react` |
| Bahasa | TypeScript 5.7, `strict`, `noUnusedLocals/Parameters` | `any` dilarang di `src/core/**` (ESLint error) |
| UI | React 18.3 | Halaman selain Design di-lazy-load |
| State | Zustand 5 | Beberapa store kecil, lihat bagian State |
| Worker | Web Worker + Comlink 4.4 | Progress dan batal untuk semua job berat |
| 3D | three **0.128 (r128)**, `@types/three` 0.128 | Dikunci di r128 demi paritas render dengan HTML lama. Jangan naikkan versi tanpa spec. Riset #007: semua efek photoreal tersedia di r128; N8AO/GTAO tidak (butuh three ≥ 0.168). |
| Post-processing 3D | `three/examples/jsm` r128: EffectComposer, SSAOPass, UnrealBloomPass, RGBELoader, PMREM, Sky, Reflector | Tanpa dependensi tambahan. Beberapa deklarasi tipe r128 keliru (`SSAOPass.OUTPUT.Default` tidak ada, `dispose` dieja `dipose`); lihat komentar di `render/photoreal.ts` (#007) |
| 2D | Canvas 2D (`components/useChart.ts`) dan SVG | Grafik ditulis manual, tanpa library chart |
| Ikon | lucide-react 0.468 | Ikon garis, stroke 1,5 |
| Penyimpanan | `localStorage` + IndexedDB (idb-keyval 6.2) | Semua akses dibungkus try/catch |
| PDF | jsPDF 4.2 | Laporan klien; ekspor PDF garis legacy ditulis manual |
| IFC | web-ifc 0.0.81 di `workers/ifc.worker.ts` | Impor siluet IFC (#004) |
| Tab keyboard | `@microsoft/focusgroup-polyfill` 1.6 | Untuk komponen `Tabs` |
| Tes | Vitest 3.2 (+ jsdom, Testing Library), Playwright 1.49 | Lihat bagian Tes |
| Kualitas | ESLint 9 (typescript-eslint, react-hooks), Prettier 3.4 | `npm run lint`, `npm run format` |
| Deploy | Vercel (`vercel.json`: `npm run build`, output `dist`) | User yang deploy. Agent tidak deploy dan tidak commit. |

Tanpa library ML, fisika, atau chart: semua rumus ditulis sendiri supaya hasilnya identik dengan HTML lama (#001).

## Arsitektur

Empat lapisan; panah = arah pemanggilan. UI tidak pernah menghitung sendiri.

```
features/ + components/   (React)          mengubah state, membaca hasil
        │
state/    (Zustand + engine.ts)            recompute instan di main thread, job berat ke worker
   │                    │
   │                workers/ (Comlink)      engine.worker, cfd.worker, ifc.worker
   │                    │
core/     (TypeScript murni: tanpa React, tanpa DOM)
        │
render/   (Three.js r128, canvas 2D)       menggambar hasil dari state
lib/      (math, storage)                  util bersama
```

Aturan yang wajib dijaga:

1. **`src/core/` murni.** Input parameter bertipe, output objek hasil. Tidak membaca DOM, store, atau global.
   Fungsi ML menerima fungsi evaluasi sebagai argumen.
2. **Satu jalur data.** UI → `useDesign` (store desain) → `state/engine.ts` menghitung → `useResult` → komponen dan
   render membaca. Komponen tidak memanggil fisika langsung untuk angka yang ditampilkan.
3. **Seeded RNG.** `mulberry32` di `lib/math.ts`; seed yang sama memberi hasil yang sama.
4. **Paritas.** Desain yang tidak memakai fitur baru harus bit-exact dengan HTML lama (golden test). Fitur baru
   menambah parameter **opsional** yang nilai bawaannya netral (contoh: `S.vx` dari #006). Daftar yang diulang oleh
   pencarian lama tidak boleh diperpanjang: `MATERIAL_KEYS` tetap 7 material legacy, karena Auto-design, precedent,
   dan image match mengulangnya. Material pasaran ada di `ALL_MATERIAL_KEYS` (#010).
5. **Warna ke three r128 lewat `safeCss`** (`render/colors.ts`). `Color.setStyle` r128 hanya membaca `hsl()` dengan
   persen bilangan bulat; string lain diabaikan dan warnanya menjadi putih (#008).

### Alur hitung (`src/state/engine.ts`)

- `startEngine()` berlangganan ke `useDesign`. Perubahan `source: 'slider'` di-debounce 100 ms (atau memakai surrogate
  fast preview bila aktif); perubahan lain dihitung di tick berikutnya; `source: 'system'` diabaikan.
- `recomputeNow()`: model OTTV instan di main thread (`computeDesign`), atau job `compute` di worker bila mode hourly
  (8.760 jam) aktif. Hasil dipublikasikan ke `useResult` (`B` geometri, `M` metrik, `SUN`, riwayat OTTV).
- `runJob(label, job, { apply })`: menjalankan job worker dengan bilah progress dan tombol batal (`JobBar`). Hanya satu
  job berjalan sekaligus. `apply: false` = hasil tidak langsung ditulis ke desain (dipakai Insights, Compare).

### Job worker (`src/workers/jobs.ts`)

`compute`, `optimize`, `kinetic`, `compareTypes`, `compareAll`, `vxOptimize`, `vxCompare`, `mixed`, `massShuffle`,
`seedShuffle`, `metric`, `pareto`, `sensitivity`, `bo`, `nsga`, `knn`, `surrogate`, `matchImage`, `fix`,
`precedent`, `optComponents`, `catalog`, `outliers`, `sweetSpot` (#012; tidak mengubah desain). `optimize` dan
`kinetic` menerima `allMat` (#010): bawaan hanya 7 material legacy, dan `lockMat` (#013): material desain tidak dicari
ulang (dipakai Quickstart iOS; bawaan mati, golden tidak berubah). CFD berjalan di `cfd.worker.ts` sendiri (lattice Boltzmann,
#003/#005); IFC di `ifc.worker.ts` (#004).

## Folder `src/`

| Folder | Isi | Spec asal |
| --- | --- | --- |
| `core/data/` | Default `S`, tabel (motif, material, SNI, preset), 28 kota legacy + 98 kota (`ALL_CITIES`). Material: 13 kunci, `MATERIAL_INFO` (harga Rp/m² + sumber, karbon, massa jenis, kekuatan, kelas api, umur, tampilan), `NOT_TYPICAL`, `materialPriceText` | #001, #004, #010 |
| `core/climate/` | Posisi matahari, EPW, iradiasi, sun hours, sumber angin per bulan desain; `rain.ts`: kecepatan jatuh tetes (Atlas 1973), diameter median (Best 1950), driving rain ISO 15927-3, pola basah fasad | #001, #005, #011 |
| `core/geometry/` | Fasad, massing, tipologi, komponen (zona tipe fasad) | #001, #003 |
| `core/physics/` | OTTV, daylight, kenyamanan, angin, per jam, per lantai, kinetic, layer overlay, DGP Wienold | #001, #004 |
| `core/ml/` | LHS/DOE, GP, BO, NSGA-II, PCA, k-means, KNN, GMM, isolation forest, regresi, surrogate | #001 |
| `core/image/` | Segmentasi dan pencocokan motif (`match.ts`), precedent berbasis bentuk (`precedent.ts`) | #001, #003 |
| `core/cfd/` | Solver LBM, domain, panas, UTCI, kelas angin Lawson (`lawson.ts`) | #003, #005, #011 |
| `core/variation/` | Zona, smoothing, firmitas, hook per tipe, optimizer per tipe, mixed facade, akustik (`S.vx`); `look.ts`: cara slider tampil di gambar (2D dan 3D memakai fungsi yang sama), `SCORE_ONLY` | #006, #009 |
| `core/quality/` | Catatan validasi model, compliance SNI 6389 | #004 |
| `core/import/`, `core/export/` | Siluet OBJ/IFC; DXF, OBJ, SVG, PNG, PDF, JSON, CSV, gbXML, IFC, ZIP | #001, #004 |
| `core/` (file) | `evaluate.ts`, `optimize.ts`, `fixMetric.ts`, `components.ts`, `componentOpt.ts`, `catalog.ts`, `trace.ts` (Ground truth), `types.ts`, `context.ts`, `sweetSpot.ts` (minimax atas 6 metrik glance, RNG ber-seed + Fisher–Yates) | #001–#004, #012 |
| `workers/` | `engine.worker`, `cfd.worker`, `ifc.worker`, `client.ts`, `jobs.ts` | #001 |
| `state/` | Store, `engine.ts`, `actions.ts`, `applyPatch.ts` (terapkan patch + toast perubahan), store per fitur (cfd, precedent, catalog, savings, site, theme, view) | #001, #012 |
| `render/` | `viewport3d.ts` (Three.js), `elevation2d.ts`, `flow3d.ts` (bidang CFD + kontur, partikel, tetes hujan), `section.ts`, `sunpath.ts`, `theme.ts` (warna canvas); `colors.ts` (`layerField`: nilai layer diinterpolasi antar pusat panel, skala target/fasad; `safeCss`); `photoreal.ts` (preset efek + pipeline post-processing), `environment.ts` (langit dari matahari desain / HDRI → PMREM), `textures.ts` (normal map prosedural, `materialTile` warna per material) | #001, #005, #007, #008, #010, #011 |
| `features/` | Satu folder per bagian: `design`, `performance`, `insights`, `library`, `compare`, `savings`, `export`, `onboarding`, `shell`, `fix`, `report` | semua |
| `components/` | `ui.tsx` (komponen bersama), `useChart.ts` | #002 |
| `styles/` | `tokens.css`, `app.css`, `landing.css` | #002 |

## State (Zustand)

| Store | Isi |
| --- | --- |
| `useDesign` | `params: DesignParams` (`S`), `source` perubahan (`slider` / `commit` / `system`), data OSM |
| `useResult` | `B`, `M`, `SUN`, status `computing`, fast preview, riwayat dan nilai sebelumnya |
| `useUi` | landing, `section` aktif, `path` awal, mode Simple/Advanced, job berjalan, toast, catatan per fitur, `lscale` skala warna layer (#008), `studioBg` latar studio `studio`/`site` (#015) |
| `useLibrary` | Varian tersimpan (IndexedDB) dan pilihan Compare |
| `useMl` | Hasil Insights (sensitivity, BO, PCA, NSGA-II, KNN, surrogate, dll.), seed, `useBo` (memori saja) |
| `useHistory` | Undo/redo parameter dan brush panel |
| `useRender` | Preset render 3D: mood environment dan 10 efek (`envgen_render`) (#007) |
| Lainnya | `useCfd`, `usePrecedent`, `useCatalog`, `useSavings`, `useSite`, `useTheme`, `useFix` |

Perubahan desain lewat `state/actions.ts`: `change(patch)` mencatat undo lalu menulis; slider memakai
`beginEdit`/`commitEdit`. Hasil analisis Insights dan Sweet spots diterapkan lewat `applyFromInsights`
(`state/applyPatch.ts`, toast berisi apa yang berubah) (#012).

## Model data penting

- `DesignParams` (`core/types.ts`): semua parameter desain. Nama properti mengikuti HTML lama (`ftype`, `motif`,
  `open`, `kang`, `dsfW`, ...).
- `S.vx` (opsional, #006): parameter Variation & Optimize. **Tidak ada `S.vx` = hasil legacy bit-exact.**
- `S.components` (#003): zona tipe fasad (komposit); id berawalan `mix-` dibuat oleh Mixed facade (#006).
- `S.panel` (#004): ukuran modul panel pasaran. `S.perFloor`, `S.dgpMode` (#004): mode opsional.
- `S.mat` / `S.mat2` (#010): 13 kunci material; tampilan, harga, dan data pasar di `MATERIAL_INFO`.
- `S.rainI` (opsional, #011): intensitas hujan studio, mm/h (kosong = 15). Hanya untuk tampilan.
- `M` (metrik): OTTV, beban, sDA, ASE, DGP, PMV/PPD, angin, runoff, biaya, karbon, plus `zones`, `firm`, `vxRows`,
  `acoustic` bila `S.vx` ada.

## Penyimpanan

| Kunci | Tempat | Isi |
| --- | --- | --- |
| `envgen_lib` | IndexedDB (migrasi dari localStorage) | Library varian |
| `envgen_mode` | localStorage | Simple / Advanced |
| `envgen_xt` | localStorage | Target layer overlay |
| `envgen_lscale` | localStorage | Skala warna layer: `target` (bawaan) atau `facade` (#008) |
| `envgen_base` | localStorage | Baseline perbandingan (OTTV, sDA, ASE, beban, karbon, kWh) |
| `envgen_tour` | localStorage | Tur sudah ditonton |
| `envgen_prefs` | localStorage | Mata uang dan tarif PLN |
| `envgen_color_scheme` | localStorage | Tema terang/gelap yang dipilih (kosong = ikut sistem) |
| `envgen_site` | localStorage | Lokasi proyek dari onboarding |
| `envgen_savings` | localStorage | Nilai what-if Savings |
| `envgen_fix` | localStorage | Preferensi dialog Fix metric |
| `envgen_cfd` | localStorage | Preferensi tampilan CFD |
| `envgen_studio_bg` | localStorage | Latar studio heat, wind & rain: `studio` (gelap, bawaan) atau `site` (#015) |
| `envgen_render` | localStorage | Render 3D: `{ env, fx }` (#007). Nilai lama `envgen_pbr = '1'` dibaca sekali dan menjadi preset Balanced |

Jaringan luar (opsional): Overpass API untuk bangunan OSM (satu endpoint + retry), Google Fonts.

## Tes dan gerbang kualitas

Jalankan dari `envelope-gen/`.

| Perintah | Isi | Wajib lolos |
| --- | --- | --- |
| `npx tsc -b --noEmit` | Typecheck strict | Ya |
| `npx eslint src` | Lint | Ya |
| `npx vitest run` | Unit, komponen, golden physics (493 skenario) dan ML (33) di Node, toleransi 1e-9 | Ya |
| `npx vite build` | Build produksi | Ya |
| `npx playwright test --project=chrome` | Golden **bit-exact** di Chrome + e2e alur utama (48 tes, ±4 menit) | Ya |
| `npm run golden:record` | Merekam ulang golden dari `legacy/` | Hanya bila diminta |

Gotcha yang sudah memakan waktu:

- Matikan vite lama sebelum Playwright: `pkill -f "vite --port"` (server dipakai ulang, HMR membuat kegagalan palsu).
- Jangan edit `src/` saat Playwright berjalan.
- Timeout tes Playwright 600 s: locator ambigu membuat run menggantung ±10 menit, bukan gagal cepat. Pakai locator
  tegas (`getByRole` + `exact`), dan `.last()` untuk toast.
- Grup sidebar Manual bisa berada di dalam section yang tertutup: pakai `revealGroup(id)` di app dan `openGroup(page,
  id)` di e2e.
- Input angka adalah `Stepper` (role `spinbutton`); di tes pakai `getByRole('spinbutton', { name })`, bukan
  `getByLabel` (tombol − / + juga memuat label).
- Tab Insights adalah `PillTabs` (role `button`), bukan `tab`.
- Render 3D (#007) dipakai lewat tombol `Render: <preset>` dan `.render-panel`. Efek hanya berlaku di mode Elevation 3D tanpa studio; `Viewport.tsx` mengirim `RENDER_OFF` untuk layer data. Untuk memeriksa efek, bandingkan screenshot efek on/off: hasil identik berarti pass tidak jalan (`pipe.configure()` harus dipanggil di `update`).
- Posisi titik di grafik canvas harus disimpan di `useRef`, bukan array per render.
- Tes "CFD preview" kadang gagal hanya saat seluruh suite berjalan; lulus bila dijalankan sendiri. "preset and slider
  change the result" sekarang menunggu slider benar-benar fokus (`toPass`) karena grup yang baru dibuka masih dirender
  (#013).
- Jangan mengimpor modul `core/physics/*` ke `state/stores.ts`: urutan modul berubah dan e2e slider gagal. Tarif PLN
  bawaan ditulis literal `DEFAULT_IDR_TARIFF` dan Vitest memastikan sama dengan `ASSUMPTIONS.tariffIdr` (#013).
- Spec sementara (screenshot) harus berada di `tests/e2e/` dan dihapus setelahnya.
- Node dan Chrome berbeda di bit terakhir `Math.sin/cos/pow`; bit-exact hanya diperiksa di Chrome.
- Assertion e2e yang gagal membuat Playwright menunggu sampai timeout tes (±10 menit). Saat mengulang satu tes, pakai
  `--timeout 90000`.
- Kartu tipe fasad di Manual bisa tersembunyi; e2e mengkliknya lewat `page.evaluate` pada `.type-card`.
- Kartu material: radio transparan menutupi kartu, jadi tes memakai `getByRole('radio', { name }).check()`.
- Toast menutupi rail kanan ±5 detik; tunggu `.toast` hilang sebelum hover di grafik tren OTTV.
- Slider Variation ada dua kali (Quick setup dan grup lengkap); batasi locator dengan `#g-vx`.

## Label versi di komentar kode

Komentar kode masih memakai label versi lama. Padanannya:

| Label di kode | Spec |
| --- | --- |
| "legacy", "v1", nama fungsi HTML (`calc`, `PH`, ...) | #001 |
| "v2", "v2 §n" | #003 |
| "v3", "v3 §n" | #004 |
| "v4" | #005 |
| "v5", "spec v5" | #006 |

Catatan: komentar "legacy v5 `shade`" di `actions.ts` merujuk versi internal HTML lama, bukan spec #006.

## Aplikasi iOS

Sumber: #013, #014, #016. Status: tiga mode Cek Fasad (Quickstart, From a photo, Compare types), hasil 2D/3D/layer,
ekspor, role dan onboarding, dan fitur per role selesai. Belum: sinkron iCloud aktif, dan persiapan rilis (ikon final,
privacy, TestFlight, ukur di perangkat). Spec #013 dan #014 tetap In progress.

### Arsitektur

- **Satu mesin hitung.** `src/bridge/protocol.ts` membungkus `runJob` dan data inti dalam protokol JSON. Op:
  - `run` (job + `summary`: 7 metrik dengan ambang `FIX` dan penghematan Rp dari `ASSUMPTIONS.tariffIdr`;
    `compareAll` juga membawa `summary` per tipe);
  - `defaults` (params, preset, 98 kota, 8 tipe, 13 material, 5 goal);
  - `quickstart` (desain dari kota/dinding/tipe/material/goal; `lat`/`lon` opsional menggantikan koordinat kota);
  - `elevation` (perekam Canvas, layer `plain|heat|wind|runoff`, posisi dinding, legenda);
  - `trace` (How we calculate dari `groundTruth`);
  - `model` (OBJ dari `objStr`);
  - `precedent` (#013 §2): foto RGBA base64 (≤ 720 px) → job `precedent` web yang sama → `S`, `summary`, dan laporan
    (kelompok warna, elemen, IoU, ΔE; label map base64). Tes Vitest memastikan hasilnya sama dengan job web.

  `npm run build:engine` mem-bundle (esbuild IIFE, Safari 18) ke
  `ios/EnvelopeGen/Resources/Engine/engine.html` (±713 KB, worker inline) + `engine.json` (versi = 12 digit hash
  sumber). `tests/unit/iosEngine.test.ts` gagal bila sumber yang dibundel berubah tanpa rebuild (termasuk
  `lib/storage.ts`).
- **EngineHost** (`ios/EnvelopeGen/Engine/EngineHost.swift` + `bridge/host.ts`): WKWebView tersembunyi (JIT; `JSContext`
  di iOS tanpa JIT), `loadHTMLString` dengan base URL https palsu, data store non-persistent, jaringan diblokir content
  rule list. Worker disiapkan lebih dulu: `run` dan `precedent` selalu mendapat worker yang belum pernah dipakai (cache
  modul inti tidak boleh memengaruhi angka), gambar dan data memakai ulang worker hangat (maks. 3). Cancel (pembatalan
  Task Swift) menghentikan worker job itu saja. Retry sekali bila proses WebContent mati.
- **2D:** `src/bridge/recorder.ts` menjalankan `render/elevation2d.ts` dengan canvas tiruan dan mengirim daftar op;
  `ElevationCanvas.swift` memutarnya di SwiftUI `Canvas` (vektor, palet terang/gelap; `showsText: false` untuk
  thumbnail dan tekstur).
- **3D:** `FacadeScene.swift`, RealityKit `ARView` non-AR. OBJ diurai di luar main thread menjadi mesh dengan normal
  per-face dan UV dari posisi di dinding. Tekstur = gambar 2D layer yang sama; ganti layer hanya menukar tekstur di
  ARView yang sama. Di dalam daftar orbit hanya geser horizontal; full screen bebas.
- **DrawingStore** (`Engine/DesignViewer.swift`): cache bersama per desain (kunci JSON params dengan key terurut + tema,
  3 desain terakhir) berisi elevasi per layer, tekstur, dan geometri; satu permintaan per kunci walau diminta beberapa
  tampilan; layer terpilih dulu, tiga lainnya paralel.
- **Ekspor** (`Features/Result/Export.swift`): PDF report A4 (ringkasan, layer, ground truth; gambar raster 2×, ±820 KB),
  brief klien 1 halaman (Design professional), OBJ, teks; semua lewat share sheet, nama file dari nama proyek.
- **Data:**
  - SwiftData `Design` (project, facade, title, source `quickstart|photo|compare`, params, summary, versi mesin,
    `units`) dan `StudioPreset` (nama, tipe, material, goal). Semua properti punya bawaan agar siap CloudKit.
  - Role di UserDefaults + iCloud key-value. UserDefaults lain: `fxIdr` (kurs Rp/US$, bawaan 17.500, estimate),
    `preQualifier` (jawaban "1,0,,1").
  - Foto dari "From a photo" hanya di memori; tidak disimpan dan tidak diunggah.
  - Argumen `-uiTest` = data in-memory, role kosong, dan tombol "Use the test photo".
- **Fitur per role** (#016): hitungan murni di `Features/Roles/RoleTools.swift` (cicilan anuitas, pre-qualifier,
  ringkasan multi-unit, sertifikasi indikatif, teks belajar), tampilan di `RoleViews.swift`. Payback mesin tetap memakai
  US$0,12/kWh (paritas legacy); bagian Monthly menghitung "Payback at your rate" = capex × kurs / hemat Rp setahun.
  Payback ringkasan multi-unit memakai basis mesin (rata-rata tertimbang), jadi satu desain sama dengan hasilnya.
- iPhone dan iPad (satu target, iOS 18, Swift 6 strict concurrency), bundle `com.brian.envelopegen`, UI bahasa
  Inggris.

### Tes dan perintah

| Perintah (dari `ios/`) | Isi |
| --- | --- |
| `xcodegen` | Membuat ulang `EnvelopeGen.xcodeproj` setelah menambah file |
| `xcodebuild test -scheme EnvelopeGen -destination 'platform=iOS Simulator,name=iPhone 17 Pro'` | Swift Testing 24 (paritas 60 skenario golden toleransi 1e-9, host mesin, ekspor, foto, fitur role) + tes UI 9 alur (Quickstart, Compare, From a photo, satu per role, Settings) |
| `npm run ios:fixture` (dari `envelope-gen/`) | Memilih ulang 60 skenario paritas dan memverifikasinya di Node |

Tes UI masih XCTest: Xcode 27.2 memblokir `import Testing` di bundle tes UI (`_Testing_Unavailable`). Pindah ke
`@Test` saat Xcode 27.3. Jalankan juga di simulator iPad. Screenshot tes ditulis ke folder `SHOTS`
(`TEST_RUNNER_SHOTS=/path xcodebuild test …`).

### Gotcha iOS

- Regex content blocker WebKit tidak mendukung `|`: satu rule per skema.
- `RealityView` dengan kamera virtual tidak merender di simulator iOS 27.2; pakai `ARView` non-AR.
- Di iOS 18+ `look(at:from:)` memakai arah depan `.positiveZ`; kamera dan cahaya harus `forward: .negativeZ`.
- Dua `ARView` aktif bersamaan membuat salah satunya kosong; viewer kartu disembunyikan saat full screen.
- `MATERIAL_INFO.idr` bisa null; di Swift opsional.
- Label aksesibilitas baris dengan judul + subjudul = judul saja (subjudul jadi hint), supaya VoiceOver dan tes UI
  menemukannya.
- Tombol yang tertutup bar bawah (`safeAreaInset`) ikut terklik oleh tes; scroll dulu.
- `Color.accentColor` mengikuti tint induk (tab memakai `TabAccent`); isi layar memakai `Color("AccentColor")`.
- Angka koordinat dan kurs memakai format `en_US_POSIX`: dengan locale Indonesia "-6.1754" terbaca -6.
- Wizard menyembunyikan tab bar; selesai wizard, ganti `path = [.result(design)]` (bukan `append`) supaya tab bar
  kembali dan Back menuju Check.
- Model wizard yang di-reset di `onChange(of: path)` bisa tertinggal oleh closure tombol bila path diubah saat sheet
  menutup; jalur dari sheet (pre-qualifier) memakai model sendiri yang di-reset sebelum navigasi.
- Swift Testing: `#expect(a.allSatisfy(\.x))` tidak terkompilasi (key path dianggap bisa throw); pakai closure.
  Literal bilangan bulat di `#expect(x == 10_000 * 17_500 / 60)` dihitung sebagai `Int`.
- Edit mode bawaan `List` untuk memilih baris memunculkan tombol hapus; Saved memakai baris centang sendiri.
