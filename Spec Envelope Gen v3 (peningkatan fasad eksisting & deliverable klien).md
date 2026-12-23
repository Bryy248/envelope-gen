# Spec Envelope Gen v3 (peningkatan fasad eksisting & deliverable klien)

Dec 23, 2026 · @Brian Chang

## Ringkasan

v1 adalah porting React + TypeScript dengan paritas penuh terhadap HTML lama. v2 menambah precedent berbasis bentuk, fasad gabungan, CFD, Ground truth, tema terang/gelap, dan laporan klien, dan semua fasenya sudah selesai. **v3** punya dua tema:

1. **Meningkatkan fasad eksisting klien.** Foto fasad dibaca (v2), lalu komponennya bisa diubah dengan slider dan dioptimasi untuk performa.
2. **Deliverable untuk klien.** Katalog solusi per tipe fasad dengan ukuran panel pasaran, savings yang bisa dipresentasikan, ekspor yang tertata, dan laporan lengkap.

Ditambah prompt terpilih dari dokumen *Envelope G Alpha: 12 Prompt Pengembangan (Fase 1 & 2)* (23 Des 2026).

Prinsip yang dipertahankan dari v1–v2:

1. **Desain lama tetap sama angkanya.** Golden test v1 (493 skenario fisika, 33 ML) tetap lolos sama persis di Chrome. Parameter baru bersifat opsional; kalau tidak dipakai, hasilnya identik.
2. **Tidak mengarang angka.** Rentang error dan ketidakpastian yang belum divalidasi ditampilkan sebagai "not yet validated". Data iklim baru mencantumkan sumbernya.
3. **UI tidak boleh membeku.** Optimasi, katalog, dan parsing file besar berjalan di Web Worker dengan progress dan tombol batal.
4. **Satu mesin laporan.** PDF dan PNG memakai tata letak yang sama (mesin laporan v2).

## Ruang lingkup

**Termasuk:** poin 1–5 dari user, dan prompt docx 1.1, 1.2, 1.3, 1.4, 1.5 (sebagai mode opsional), 2.2, 2.3, 2.5, 2.6 (sebagian, karena CFD sudah ada).

**Ditunda** (tidak dipilih user, butuh keputusan atau akun eksternal):

- 1.6 Toggle Bahasa Indonesia (UI tetap Inggris sesuai keputusan v1).
- 2.1 Simulasi referensi EnergyPlus/Pollination (butuh akun, API key, dan biaya).
- 2.4 Penyimpanan cloud & kolaborasi (butuh database dan login).

**Tidak termasuk:**

- Ekspor `.skp` native. Format SketchUp tertutup dan tidak ada penulis resmi untuk browser. Keputusan user: cukup OBJ yang sudah ada (SketchUp Pro mengimpor OBJ). UI Export menyebutkan hal ini.

## 1. Preview segmentasi yang bisa diperbesar

**Sekarang:** di Motif library, pratinjau segmentasi (gambar asli, hasil segmentasi, kepadatan bukaan, dan lapisan klaster 1–k) tampil sebagai thumbnail kecil yang sulit dibaca.

**Yang diinginkan:**

- Klik thumbnail mana pun untuk membuka **dialog pratinjau** (dialog native, bisa ditutup dengan klik di luar atau Esc).
- Isi dialog:
  - gambar besar;
  - navigasi ke lapisan sebelumnya dan berikutnya (tombol dan panah keyboard);
  - label lapisan dan pengali bukaan (misalnya "Layer 3 · ×1.27");
  - pilihan tampilan "Original / Segmented / Overlay";
  - zoom (fit, 100 %, 200 %) dan geser.
- Hal yang sama berlaku untuk pratinjau precedent v2: label map klaster, masker bukaan, dan beda foto vs model.

**Kriteria penerimaan:** dialog bisa dioperasikan dengan keyboard dan punya nama yang bisa dibaca screen reader; gambar di-render tajam (tanpa smoothing untuk masker).

## 2. Komponen fasad interaktif dan optimasi performa (fasad eksisting)

**Tujuan:** setelah foto fasad klien dibaca, desainer bisa mencoba perbaikan pada komponennya, misalnya sirip lebih dalam atau louver lebih rapat, dan melihat efeknya langsung.

**Yang diinginkan:**

1. **Slider untuk semua parameter komponen.** Kolom angka diganti slider dengan nilai di sampingnya, mengikuti pola slider Variation:
   - sirip: jarak, lebar, kedalaman, profil;
   - louver: posisi pita, pitch, kedalaman, sudut;
   - rangka: pitch, lebar, kedalaman;
   - zona: batas kiri, kanan, atas, bawah.

   Pratinjau 2D dan 3D serta semua angka ikut berubah saat slider digeser. Selama slider digeser dipakai pratinjau cepat; perhitungan penuh dijalankan saat slider dilepas.
2. **Tombol "Optimize components for performance"** di grup Facade components:
   - Yang diubah hanya parameter komponen: kedalaman, jarak, pitch, sudut, dan posisi pita. Tipe fasad, masker bukaan dari foto, warna, dan jumlah komponen tetap.
   - Tujuannya dipilih user: Cooling (OTTV), Daylight, Glare, atau Balanced (gabungan berbobot). Bisa dengan syarat "jangan sampai metrik lain yang lolos jadi gagal" (memakai ulang mesin v2 "Find a passing option").
   - Ada grafik proses, maksimal 3 opsi, serta tombol "Use this" dan "Restore original", sama dengan dialog v2.
3. **Batasan realistis yang bisa diatur:** kedalaman maksimum (default 1,2 m), jarak minimum sirip, dan pitch minimum louver, supaya hasilnya bisa dibangun.
4. **Tanda "Enhanced from photo"** pada komponen yang sudah diubah dari hasil foto, plus tombol "Show original" untuk membandingkan sebelum dan sesudah (OTTV, sDA, ASE, DGP, biaya).

**Kriteria penerimaan:**

- Optimasi hanya mengubah parameter yang diizinkan (dites).
- Hasilnya tidak lebih buruk dari awal untuk metrik tujuan.
- Undo mengembalikan semuanya.

## 3. Katalog Library: solusi terbaik per tipe fasad dan ukuran panel pasar

**Yang diinginkan:**

- Bagian baru **"Catalog"** di Library: untuk setiap tipe fasad (8 tipe) dan setiap ukuran panel pasar, app otomatis mencari desain dengan performa terbaik untuk lokasi, orientasi, dan ukuran fasad saat ini.
- **Ukuran panel** (kelipatan 30 cm, keputusan user), masing-masing dicek ke produk yang ada di pasar:

| Panel (cm) | Contoh produk pasar |
| --- | --- |
| 60 × 60 | Panel GRC / keramik fasad, plat perforasi potong |
| 60 × 120 | Panel GRC, terracotta, plat perforasi |
| 90 × 180 | Plat perforasi, panel metal |
| 120 × 120 | ACP / plat perforasi potong |
| 120 × 240 | ACP dan plat logam lembaran standar 1220 × 2440 mm |
| 150 × 300 | Plat perforasi lembaran 1500 × 3000 mm |

  **Hasil verifikasi (Dec 23, 2026):** daftar final menjadi 30×60 (panel terracotta lebar 300 mm, NBS Source), 60×120 (GRC 600×1200, NBS Source), 90×180 (GRC lebar 900, NBS Source), 120×240 (ACP dan plat perforasi 1220×2440, ukuran stok paling umum), 120×300 (ACP 1220×3050) dan 150×300 (plat perforasi 1500×3000). Ukuran 60×60 dan 120×120 diganti karena tidak ditemukan sumber produk yang jelas. Tidak ada standar ISO/EN untuk ukuran ini; konfirmasi ke pemasok tetap disebut di UI dan laporan.
  **Implementasi:** katalog memakai auto-design yang sudah ada (`runOptimize`, mengikuti "What matters most?") per kombinasi di worker, dengan variasi ritme grid = 0. 48 entri sekitar 4 detik.
- **Modul panel persegi panjang:** parameter opsional baru `panel: { w, h }` (meter). Kalau diisi, grid panel memakai lebar dan tinggi itu (baris = tinggi fasad / h, kolom = lebar / w). Kalau kosong, perilakunya sama dengan `mod` lama, jadi golden aman.
- **Isi tiap kartu katalog:**
  - thumbnail elevasi dan 3D kecil;
  - tipe dan ukuran panel;
  - OTTV, sDA, ASE, DGP, biaya, dan payback, dengan status pass/fail;
  - jumlah panel dan perkiraan jumlah panel utuh vs potongan;
  - tombol **Use this design** dan **Save to my library**.
- **Pembuatan katalog:**
  - Tombol **Build catalog** menjalankan 8 tipe × 6 ukuran = 48 optimasi di worker, dengan progress per tipe dan bisa dibatalkan.
  - Hasil disimpan di IndexedDB per kombinasi lokasi, orientasi, ukuran fasad, dan tujuan, dan dipakai ulang kalau kombinasinya sama.
  - Filter: tipe, ukuran panel, "hanya yang lolos semua", dan urutan (OTTV, biaya, payback).
- **Ekspor katalog** ke PDF/PNG (lembar katalog) memakai mesin laporan.

**Kriteria penerimaan:** 48 entri terisi untuk desain default dalam waktu wajar (target < 60 detik di laptop menengah); setiap entri bisa diterapkan dan hasilnya sama dengan yang tertera.

## 4. Savings interaktif: bare glazing vs dengan fasad

**Yang diinginkan:**

- Halaman Savings menampilkan perbandingan berdampingan **Bare glazing vs With facade**:
  - kartu besar untuk listrik pendinginan, beban puncak, penerangan, biaya energi per tahun (Rp/US$), CO₂, dan EUI;
  - selisih dalam angka dan persen.
- **Grafik interaktif:**
  - biaya kumulatif selama umur desain, dengan titik balik modal (payback) ditandai;
  - batang perbandingan per kategori energi;
  - grafik bulanan kalau simulasi per jam aktif.

  Hover atau fokus menampilkan nilai, ada tabel data alternatif untuk aksesibilitas, dan grafik bisa dioperasikan dengan keyboard.
- **Kontrol "what-if"** yang hanya memengaruhi tampilan Savings: tarif listrik, kenaikan tarif per tahun, umur, dan diskonto, dengan tombol kembali ke nilai desain.
- **Ekspor Savings** ke PDF dan PNG untuk klien.

**Kriteria penerimaan:** angka sama dengan Performance untuk parameter yang sama; ekspor berisi grafik dan tabel.

## 5. Export dibagi tab, dan Export all

**Struktur halaman Export:**

| Tab | Isi |
| --- | --- |
| **Design** | PNG line art, PDF vector line, SVG line, JSON Grasshopper, DXF, OBJ (catatan: SketchUp mengimpor OBJ), **IFC4** (baru), **gbXML** (baru, prompt 2.2) |
| **Performance & Ground truth** | Laporan klien v2 (PDF/PNG, dengan atau tanpa Ground truth), CSV performa, CSV/JSON Ground truth, laporan kepatuhan (bagian 6.3) |
| **Savings** | Laporan Savings PDF/PNG, CSV data savings |

- Subtab memakai pola tab ARIA yang sama dengan Performance (focusgroup, `hidden="until-found"`).
- **Tombol "Export all"** di kanan atas halaman Export:
  - **Full report (PDF)** atau **Full report (PNG)**: satu laporan lengkap berisi data desain, gambar 2D dan 3D, performa rinci, Ground truth, savings, kepatuhan, komponen fasad (termasuk asal dari foto), metode, dan asumsi;
  - **All files (.zip)**: semua file desain, laporan PDF, CSV, dan JSON.
- **IFC4:** ditulis langsung sebagai teks STEP (tanpa pustaka). Isinya IfcProject → IfcSite → IfcBuilding → IfcBuildingStorey, dengan IfcWall (badan), IfcCurtainWall/IfcPlate untuk layar, IfcWindow untuk bukaan, dan IfcMember untuk sirip dan louver. Pset berisi metrik utama (OTTV, SHGC). Divalidasi dengan membukanya di viewer IFC.
- **gbXML:** mengikuti skema gbxml.org (Campus/Building/Space/Surface/Opening) dengan geometri dari outline dan WWR, plus material. Metrik ditaruh di elemen yang valid menurut skema. Divalidasi terhadap XSD.

**Kriteria penerimaan:** semua file terunduh dengan pola nama yang sama dengan v1; IFC terbuka di viewer IFC; gbXML lolos XSD.

## 6. Prompt terpilih dari dokumen 12 prompt

### 6.1 Catatan model dan validasi, serta rentang ketidakpastian (prompt 1.1 + 1.2)

- Panel **"Model notes & validation"** di Performance (dan di laporan): asumsi utama diambil langsung dari kode, misalnya single-zone lumped, Cp analitik, SC₀ 0,64, ΔT 15/5 K, dan COP.
- Tabel **Metrik | Rentang error vs EnergyPlus/Radiance | Catatan** untuk OTTV, sDA, ASE, beban angin, dan DGP. Semua isinya "not yet validated" sampai ada studi nyata.
- Tombol **"How we validate this"** membuka dialog metodologi yang jujur.
- Konfigurasi `UNCERTAINTY` per metrik dan per kondisi (massing aktif, hourly), **bernilai awal null**. Kartu KPI menampilkan "(± x %)" kalau terisi, atau "not yet validated" kalau null, dengan tooltip kondisi model.
- Logika perhitungan tidak diubah.

### 6.2 Database iklim 80–100 kota (prompt 1.3)

- Kota baru **ditambahkan di belakang** 28 kota yang ada, sehingga indeks lama tetap dan golden test tidak berubah. Prioritasnya Asia Tenggara, Afrika, dan Amerika Latin.
- GHI tahunan diambil dari sumber yang bisa dicek, yaitu **NASA POWER** (rata-rata klimatologi), dengan sumber dan tanggal pengambilan dicantumkan per kota.
- Pencarian type-ahead di atas pemilih kota.
- Tautan ke **climate.onebuilding.org** dengan petunjuk mengunduh dan mengunggah `.epw`.
- Parser `.epw` dicek terhadap format resmi (8 baris header, 8.760 baris data; kolom 6 dry-bulb, 13 GHI, 14 DNI, 15 DHI, 21 kecepatan angin) dan dites.
- **Implementasi (Dec 23):** 70 kota baru di `src/core/data/cities.ts` (total 98), GHI dari NASA POWER climatology `ALLSKY_SFC_SW_DWN` × 365, diambil Dec 23, 2026 (cek: Jakarta 1.764 vs 1.750 bawaan). `CITIES` lama tetap untuk `rankCities` dan training kNN (golden); `nearest()`, onboarding, dan pencarian memakai `ALL_CITIES`. Parser EPW kini mengabaikan kode hilang (radiasi 9999, dry-bulb 99.9) dan dites di `tests/unit/epw.test.ts`.

### 6.3 Compliance checker (prompt 2.5)

- Konfigurasi `CODES`, dimulai dari **SNI 6389** (edisi berlaku dicek saat implementasi). Kode lain (ASHRAE 90.1, NCC, BCA) hanya ditambahkan setelah metode resminya dicek, tanpa memaksakan batas OTTV pada kode yang memakai metrik lain.
- Dropdown "Building code", dengan default mengikuti lokasi.
- `complianceReport()` → `{ pass, items: [{ metric, value, limit, pass }] }`, ditampilkan sebagai status PASS/FAIL dan tabel per metrik.
- Ekspor PDF memakai mesin laporan.
- Catatan tegas: ini alat skrining awal, bukan dokumen kepatuhan resmi.

### 6.4 DGP Wienold sebagai mode opsional (prompt 1.5)

- DGP yang sekarang (port dari HTML) tetap menjadi default supaya golden tidak berubah.
- Mode **"Simplified Wienold DGP"**: DGP = 5,87e-5·Ev + 9,18e-2·log₁₀(1 + Σ Ls²·ωs / (Ev^1,87·P²)) + 0,16, dengan konversi Ivert ke lux.
- Kategori: < 0,35 imperceptible, 0,35–0,40 perceptible, 0,40–0,45 disturbing, > 0,45 intolerable.
- Lapisan glare diwarnai per kategori, dan disebutkan bahwa ini penyederhanaan, bukan ray-tracing.
- **Implementasi (Dec 23):** `S.dgpMode = 'wienold'` (opsional; default tetap). Sumber silau = sel terbuka di pita jendela, mata duduk 2 m dari fasad, indeks posisi Guth, efikasi 93 lm/W (langsung) dan 120 lm/W (difus). Kode di `src/core/physics/wienold.ts`; UI di Performance → Model notes & validation. Compliance: `src/core/quality/compliance.ts` (SNI 6389:2020: OTTV ≤ 35 dinilai, RTTV dan OTTV seluruh bangunan "not assessed" kecuali mode 360°).

### 6.5 Model termal per lantai (prompt 1.4)

- Toggle **"Per-floor detail (slower)"** di grup Performance model; default tetap lumped (golden aman).
- Loop per lantai di dalam loop jam. Kalau massing aktif, solar factor per lantai dihitung dengan offset `warpPoint()` (setback, taper).
- Hasil diagregasi dengan bobot luas, ditambah array `perFloor` yang ditampilkan sebagai tabel dan grafik per lantai.
- Target waktu: maksimal sekitar 2× versi lumped untuk 10 lantai.

### 6.6 Impor IFC (prompt 2.3)

- "Import .ifc" di grup Base model memakai **web-ifc** (WASM) di Web Worker.
- Outline diambil dari IfcWall/IfcCurtainWall, dengan pilihan storey dan bidang proyeksi.
- **Poligon cekung dipertahankan** (`S.polyN`), dan `build()`/`spanAt()` dicek untuk bentuk cekung.
- Pratinjau sebelum "Apply".

- **Implementasi (Dec 23):** `S.perFloor` (`src/core/physics/hourlyFloors.ts`), identik dengan lumped untuk 1 lantai, ×1,1 waktu untuk 10 lantai. Twist dan offset massing dipakai; kinetik tetap lumped. Kartu "Per-floor detail" di Performance.
- **Impor IFC (Dec 23):** `src/core/import/silhouette.ts` (rasterisasi, flood-fill, telusur batas; poligon cekung dipertahankan, bukaan jendela terisi), `src/core/import/ifcOutline.ts`, `src/workers/ifc.worker.ts`, dialog `IfcImport.tsx` dengan pilihan elevasi dan storey serta pratinjau. Worker ±3,6 MB + WASM 1,7 MB, hanya dimuat saat dipakai.

### 6.7 Peta Cp dari CFD (prompt 2.6, sebagian)

- **Implementasi (Dec 23):** `CfdSim.facadeCp()` → `CfdKpi.cp`; lapisan Wind 2D memakai Cp solver bila run CFD untuk desain ini sudah selesai, dan model analitik bila belum.
- CFD sudah ada (v2, lebih lengkap dari prompt). Yang ditambah: **Cp per titik di fasad** dari hasil solver (tekanan di muka fasad), ditampilkan sebagai heatmap di lapisan Wind 2D bila CFD sudah konvergen, dengan model analitik sebagai cadangan.

## 0. Lokasi proyek di onboarding (tambahan, Dec 23, 2026)

- Sebelum memilih cara mulai, landing page meminta **lokasi proyek**: nama kota atau tapak (pencarian dari daftar kota, atau nama bebas), **latitude dan longitude** (terisi otomatis bila kota dipilih, atau lewat "Use my location"), dan **arah fasad** (8 arah mata angin).
- Kartu cara mulai baru aktif setelah lokasi dikonfirmasi. Validasi dijalankan saat kolom ditinggalkan dan saat dikirim, dan fokus dipindah ke kolom pertama yang salah.
- Lokasi disimpan (`envgen_site`) dan langsung diterapkan ke desain (lat, lon, azimuth). Karena semua perhitungan membaca lokasi dari desain, matahari, iklim, angin, CFD, katalog, laporan, dan nama file ikut lokasi ini. Nama tapak dipakai di laporan dan nama file ekspor.
- **Selesai Dec 23**, dengan tes e2e.

## Milestone pengerjaan

| Fase | Isi | Gerbang |
| --- | --- | --- |
| 1 | Preview segmentasi yang bisa diperbesar (§1) · **selesai Dec 23** | e2e dialog + keyboard |
| 2 | Slider komponen + optimasi komponen untuk performa (§2) · **selesai Dec 23** | Tes batasan parameter + e2e |
| 3 | Export dibagi tab + Export all + IFC4 + gbXML (§5) · **selesai Dec 23** | IFC terbuka di viewer, gbXML lolos XSD |
| 4 | Savings interaktif + ekspor (§4) · **selesai Dec 23** | Angka sama dengan Performance |
| 5 | Modul panel persegi panjang + katalog Library (§3) · **selesai Dec 23** | Golden v1 tetap lolos; 48 entri katalog |
| 6 | Catatan model & ketidakpastian, compliance checker, DGP Wienold opsional (§6.1, 6.3, 6.4) · **selesai Dec 23** | Golden tetap lolos |
| 7 | Database iklim + pencarian + cek parser EPW (§6.2) | Golden tetap lolos; sumber GHI tercatat · **selesai Dec 23** |
| 8 | Model per lantai + impor IFC + peta Cp CFD (§6.5–6.7) | Golden tetap lolos · **selesai Dec 23** |

Fase 3 dikerjakan sebelum 4 dan 5 karena tab Export menjadi tempat ekspor Savings dan katalog. Fase 5 menyentuh `build()`, jadi golden dijalankan ulang di Chrome sebelum lanjut.

## Keputusan

| Topik | Keputusan (Dec 23, 2026) |
| --- | --- |
| Spec | v3 terpisah; v2 ditutup sebagai catatan yang sudah dibangun |
| Ukuran panel katalog | Kelipatan 30 cm sesuai ukuran pasar (60×60, 60×120, 90×180, 120×120, 120×240, 150×300), diverifikasi ke produk |
| SketchUp | Tidak ada format baru; OBJ yang sudah ada (catatan di UI) |
| Prompt docx 1.6, 2.1, 2.4 | Ditunda (tidak dipilih) |

## Pertanyaan terbuka

- [ ] **Tujuan default optimasi komponen (§2):** Cooling (OTTV) atau Balanced?
- [ ] **Kedalaman maksimum komponen yang realistis (§2):** default 1,2 m, atau ada batas lain dari praktik/klien?
- [ ] **Katalog (§3):** optimasi untuk tujuan apa? Usulan: tujuan yang dipilih di Quick setup ("What matters most?").

## 9. Perapian bahasa UI (tambahan, Dec 23, 2026)

Tujuannya agar istilah teknis machine learning tidak muncul di alur kerja arsitek. Logika tidak berubah; yang diganti hanya teks UI.

### 9.1 Image input (dikerjakan dari sesi Claude lain, dicek tidak bertabrakan)

| Sebelum | Sesudah |
|---|---|
| Segmentation clusters (k-means, k) | Image zones (light to dark) |
| "segmented with k-means on pixel brightness … k clusters …" | "split into zones from dark to light. Each zone gets its own opening density …" |
| Pratinjau: `2 · Segmented, k=4`, `Layer 1`, `cluster 1` | `2 · 4 zones`, `Zone 1`, `zone 1` |
| `1 · Original (stretched to 14×6.07 m)` | `1 · Original` (ukuran dipindah ke keterangan; label tidak lagi bertumpuk) |
| `3 · Opening density applied` | `3 · Opening density` |
| Colour clusters / Cluster 1 (laporan precedent) | Colour groups / Colour group 1 |
| Pesan "Press Generate model from image …" (tombolnya tidak ada) | "Check the zones in the preview, then press Pattern match only or Rebuild from photo …" |
| Catatan precedent "check the layers and Invert" | "check the zones and Invert" |

Halaman Insights tetap memakai nama metodenya (PCA, NSGA-II, dan lain-lain) di nama tab, karena di sana metode itulah konteksnya.

### 9.2 Insights

- Paragraf panjang "Classical ML only: regression, Gaussian processes, PCA, k-means, NSGA-II, … the physics simulation stays the reference." **dihapus**.
- Sebagai gantinya, setiap analisis menampilkan penjelasan singkat untuk tab yang sedang dipilih, dengan tiga baris: **What it is for**, **When to use it**, **How to read it**. Isinya:

| Tab | What it is for | When to use it | How to read it |
|---|---|---|---|
| 1 · Sensitivity | Which design settings change the chosen result the most | Before fine-tuning, to know which sliders matter | Longer bar = bigger effect; right raises, left lowers |
| 2 · Bayesian optimisation | Best design for one goal in few simulations, learning where to look next | Strongest option for one target (e.g. lowest OTTV) | Score improves over tries; apply the best when it stops improving |
| 3 · Variants (PCA) | Map of saved variants, similar designs close together, grouped | Short list of truly different options for a client | Far apart = different; groups = similarity, not quality |
| 4 · Pareto (NSGA-II) | Trade-off designs between energy, daylight and cost | Show a client the range of sensible options and their cost | Each point is a fair compromise; click to apply |
| 5 · Climate KNN | Built-in cities with the closest climate and what worked there | Start of a project: starting motif and open area | Suggestion only; your own site stays the reference |
| 6 · Image GMM | Reads a photo into zones by brightness and texture | When the simple zone split reads the photo wrongly | Each colour is a zone; apply to follow those zones |
| 7 · Fast estimator | Quick stand-in for the full calculation, instant estimates | Fast what-ifs; confirm with the full calculation | Shown error = how far off it may be; retrain after changes |
| 8 · Calibration & outliers | Compares the model with measurements, flags unusual designs | When you have measured data from a building | Slope ≈ 1, intercept ≈ 0 = model matches; changes no result |

- Kode: `ABOUT` dan `AboutTab` di `src/features/insights/InsightsPage.tsx`.
- Sisa istilah teknis yang belum diubah (menunggu keputusan): opsi "Local clusters (k-means): blend with global" di grup tipe fasad.

