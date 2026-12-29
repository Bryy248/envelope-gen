# Flow: alur aplikasi Envelope Gen

Dokumen hidup. Isinya alur aplikasi **sekarang**, dari layar pembuka sampai ekspor. Setiap bagian menyebut spec
asalnya ([daftar spec](specs/README.md)). Detail teknis ada di [tech.md](tech.md), tampilan di [design.md](design.md).

Terakhir diperbarui: 29 Des 2026 (sampai spec #007).

## Peta besar

```
Landing ── konfirmasi lokasi ── pilih 1 dari 6 jalur awal
                                     │
                                     ▼
Studio (header: Design · Performance · Insights · Library · Compare · Savings · Export)
   Design ──► angka langsung di rail kanan ──► Performance (detail, Ground truth, Fix metric)
     │                                            │
     ├── Insights (ML: cari/terapkan desain) ◄────┘
     ├── Library (simpan varian, katalog) ──► Compare (A/B, semua tipe)
     ├── Savings (vs kaca polos, USD/IDR)
     └── Export (file desain, performa, savings, laporan klien)
```

Semua bagian membaca desain yang sama (`useDesign`). Mengubah sesuatu di bagian mana pun langsung mengubah angka di
semua bagian (#001).

## 1. Landing dan onboarding

Sumber: #001 (jalur awal, tur), #004 §0 (lokasi dulu), #002 (palet landing).

1. **Konfirmasi lokasi.** Isi nama kota/site (atau lat/long) dan arah fasad (8 orientasi), lalu **Confirm site**.
   Keenam jalur awal baru aktif setelah lokasi dikonfirmasi. Lokasi disimpan (`envgen_site`).
2. **Walkthrough** empat langkah (Pick a type → Auto-design to a goal → Explore layers → Tune & export), bisa dijeda.
3. **Pilih jalur awal.** Semua jalur membuka studio yang sama; bedanya bagian pertama, mode, dan panel yang tampil.

| Jalur | Membuka | Mode | Catatan |
| --- | --- | --- | --- |
| Quickstart | Design | Simple | Pilih preset/tipe, lalu Auto-design ke tujuan |
| Manual control | Design | Advanced | Sidebar 6 section (lihat 2.2) |
| Precedent input | Design | (tetap) | Pilih foto → fasad dibangun ulang dari foto (#003 §1) |
| Compare presets | Compare | (tetap) | Menjalankan job `compareAll`: auto-design 8 tipe lalu diurutkan |
| Site-first | Design | Simple | Lokasi dan iklim dulu, lalu fasad |
| Import design | Library | (tetap) | Buka varian tersimpan |

4. **Tur 60 detik** muncul sekali (`envgen_tour`). Tombol **Help** ("How do I…?") selalu ada di header; tiap tautan
   "Show me" membuka grup terkait (`revealGroup`).

## 2. Design

Sumber: #001 (inventaris Design), #003, #005, #006.

Tata letak tiga kolom: **panel kontrol** (kiri) · **viewport + panel pendukung** (tengah) · **rail hasil** (kanan:
OTTV + tren, Glance, site plan, KPI lain).

### 2.1 Siklus kerja

1. User mengubah kontrol → `useDesign` berubah.
2. Slider: angka dihitung ulang ±100 ms setelah berhenti (atau estimasi surrogate bila Fast preview aktif). Tombol dan
   pilihan: langsung. Mode hourly: job di worker dengan bilah progress.
3. Rail kanan, viewport, dan semua bagian lain ikut berubah. **Undo** dan **Reset** ada di header.
4. Job berat (Auto-design, Optimize, Fit kinetic, Match image, dll.) memakai bilah progress dengan tombol **Cancel**.
   Hanya satu job sekaligus.

### 2.2 Panel kontrol

- **Simple / Advanced** (header): Simple menyembunyikan grup ahli; fitur tidak dikunci.
- **Jalur Manual** memakai 6 section (#006, "Sidebar mode Manual"):
  1. Quick setup & presets: tipe fasad, **Variation & Optimize ringkas untuk tipe yang dipilih**, goal, kaca, scope,
     Auto-design, Compare all 8 types, presets.
  2. Site, climate & context: lokasi dan iklim, angin, blok konteks/OSM.
  3. Massing & envelope: model dasar dan dimensi (outline, IFC/OBJ, arah, ukuran, WWR, kedalaman lantai), parametric
     massing, envelope & sub-frame.
  4. Facade system & components: tipologi & kinetic, **Variation & Optimize lengkap**, komponen fasad (zona tipe),
     add-on global.
  5. Pattern, panel & material: motif & modul, variasi & transformasi panel, material.
  6. Simulation, comfort & optimization (Advanced saja): kenyamanan, model performa detail & ekonomi, optimasi global.
- **Jalur lain** memakai daftar grup datar lama (tanpa section).
- **Variation & Optimize** (#006): zona per pita lantai mengikuti paparan matahari dan angin. Semua slider netral secara
  bawaan; begitu digeser, `S.vx` dibuat dan angka per zona muncul (Performance → kartu zona). Tombol: Optimize this
  type, Mixed facade by zone, Remove mixed zones, Turn variation off.

### 2.3 Viewport

- 2D / 3D, mode Elevation, Heat, Wind, Runoff, dan layer overlay (Daylight, Glare, Sky view, Sun hours, Surface temp,
  Wind load, Carbon, Worst issue). Layer punya target min/max yang bisa diubah (`envgen_xt`); metrik yang gagal bisa
  dibuka ke Fix metric.
- Klik panel di Elevation untuk transformasi per panel; brush dengan undo/redo.
- **Wind studio** (#005): tampilan penuh angin dan panas (bidang, partikel, garis arus 3D, potongan, sun path), slider
  tanggal dan jam, angin mengikuti bulan desain.
- **Render** (#007, menggantikan "Realistic materials" dari #006): tombol `Render: <preset>` di bilah viewport saat 3D
  tampil membuka popover berisi:
  - preset Off · Fast · Balanced · High (bawaan Off; mengubah satu centang menjadikannya Custom);
  - environment: langit dari matahari desain (bawaan), Overcast, Studio, Golden hour;
  - 10 efek: environment lighting, tone mapping ACES, soft shadows, ambient occlusion, bloom, fog, surface detail,
    daun dan foil tembus cahaya, motion blur, ground reflection.

  Efek hanya berlaku di mode Elevation di luar Wind studio; layer data tetap memakai warnanya. Saat kamera digerakkan,
  AO dan pantulan dimatikan sementara, lalu satu frame penuh digambar setelah kamera berhenti. Jendela menyala saat
  matahari di bawah sekitar 6°. Pilihan disimpan per browser.

### 2.4 Precedent (#003 §1)

Foto → segmentasi zona → struktur (solid/void, grid, elemen, bukaan) → fasad gabungan beberapa tipe. Laporan
precedent menampilkan tingkat kemiripan dan apa yang ditebak; label elemen dan tinggi lantai bisa dikoreksi lalu
**Rebuild**.

## 3. Performance

Sumber: #001, #003 §2 dan §5, #004 §6, #006.

- Tab **Performance**: glance dengan status per metrik, KPI, tabel, Pareto, model notes & validation, compliance SNI,
  per lantai, kartu zona (`S.vx`).
- Tab **Ground truth**: rincian rumus dan nilai antara dari model fisika.
- **Fix metric** (#003 §2): klik metrik yang gagal → dialog mencari parameter sampai lolos tanpa mengganti tipe fasad,
  dengan grafik per ronde, batas ronde, dan opsi "jangan membuat metrik lain gagal".
- Kartu laporan klien (PDF/PNG) ada di atas halaman. Gambar 3D di laporan memakai preset render High tanpa motion blur,
  dengan mood environment yang dipilih user (#007).

## 4. Insights

Sumber: #001 (modul ML), #004 §9.2 (teks per tab), perbaikan 28 Des 2026.

Delapan tab (Simple menampilkan 3): Sensitivity, Bayesian optimisation, Variants (PCA), Pareto (NSGA-II), Climate
KNN, Image GMM, Fast estimator, Calibration & outliers. Tiap tab punya penjelasan "What it is for / When to use it /
How to read it". Random seed di kanan atas (kosong = acak).

Alur terapkan hasil: **Run** → lihat grafik → **Apply** (BO, Pareto, Climate KNN) atau klik titik (Pareto, Variants)
→ toast menyebut parameter yang berubah ("Open area 40 → 15, …"); bila desain sudah sama, toast bilang tidak ada yang
berubah. Undo membatalkan. Image GMM mengganti zona gambar dan menjalankan ulang Match image.

## 5. Library dan Compare

Sumber: #001, #004 §3, #006.

- **Library**: simpan varian (tanpa gambar), buka, hapus, ekspor/impor JSON, pilih untuk Compare, "Use as preset"
  (#006). **Katalog**: solusi terbaik per tipe fasad dengan ukuran panel pasaran (job `catalog`).
- **Compare**: matriks A/B sampai 4 varian, perbandingan semua tipe, dan "Compare variation" (desain dengan `S.vx`
  vs tanpa).

## 6. Savings

Sumber: #001, #004 §4, #006.

Perbandingan dengan kaca polos (bare glazing): energi, biaya, karbon, payback, NPV. Mata uang USD atau IDR (tarif PLN
bawaan Rp 1.444,70/kWh). Nilai what-if (tarif, kenaikan tarif, umur desain, diskonto, kurs) memakai stepper dan
disimpan. Baris tambahan dari #006: air irigasi, energi aktuator/blower, PV.

## 7. Export

Sumber: #001, #004 §5, #006.

Tiga tab: **Design** (PNG, PDF, SVG, JSON Grasshopper, DXF CNC, OBJ, IFC, gbXML), **Performance & Ground truth**,
**Savings**, plus **Export all** (ZIP). Nama file `envelope-gen_<tipologi>_<kota>_<tanggal>.<ext>`. JSON/CSV memuat
tabel zona dan DXF punya layer `ZONES` bila `S.vx` ada. Format tertutup (.skp, .rfa, GDL, .3dm) tidak didukung;
SketchUp memakai OBJ.
