# Flow: alur aplikasi Envelope Gen

Dokumen hidup. Isinya alur aplikasi **sekarang**, dari layar pembuka sampai ekspor. Setiap bagian menyebut spec
asalnya ([daftar spec](specs/README.md)). Detail teknis ada di [tech.md](tech.md), tampilan di [design.md](design.md).

Terakhir diperbarui: 2 Jan 2027 (sampai spec #016; app iOS #013/#014 sebagian di bagian 8).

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
| Quickstart | Design | Simple | Pilih preset/tipe dan material, lalu Auto-design ke tujuan |
| Manual control | Design | Advanced | Sidebar 6 section (lihat 2.2) |
| Precedent input | Design | (tetap) | Pilih foto → fasad dibangun ulang dari foto (#003 §1) |
| Compare presets | Compare | (tetap) | Menjalankan job `compareAll`: auto-design 8 tipe lalu diurutkan |
| Site-first | Design | Simple | Lokasi dan iklim dulu, lalu fasad |
| Import design | Library | (tetap) | Buka varian tersimpan |

4. **Tur 60 detik** muncul sekali (`envgen_tour`). Tombol **Help** ("How do I…?") selalu ada di header; tiap tautan
   "Show me" membuka grup terkait (`revealGroup`).

## 2. Design

Sumber: #001 (inventaris Design), #003, #005, #006, #008–#012.

Tata letak tiga kolom: **panel kontrol** (kiri) · **viewport + panel pendukung** (tengah) · **rail hasil** (kanan:
OTTV + tren, Glance, site plan, KPI lain).

Rail hasil (#012):

- **Tren OTTV:** diarahkan, diklik (pin), atau difokus, grafik menampilkan satu titik per perubahan. Titik terdekat
  menampilkan nilainya, mis. "Change 3 of 6: 41.2 W/m² (−1.3)"; panah kiri/kanan berpindah titik.
- **Results at a glance → Find sweet spots** (tombol utama):
  - mencoba ±600 desain tipe fasad yang sama (parameter tipe, kaca, material);
  - tiap metrik dinormalisasi terhadap rentang yang ditemukan, lalu dicari desain dengan metrik terburuk paling kecil;
  - dialog menampilkan desain saat ini dan 3 sweet spot: nilai, ▲▼, kolom Worst, kalimat ringkas, dan **Apply**
    (toast + Undo);
  - bila desain saat ini sudah terbaik: "already the most balanced".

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
  1. Quick setup & presets: tipe fasad, **Variation & Optimize ringkas untuk tipe yang dipilih**, **Facade material**
     (13 kartu, #010), goal, kaca, scope, opsi "Let Auto-design pick from all 13 materials" (bawaan mati), Auto-design,
     Compare all 8 types, presets.
  2. Site, climate & context: lokasi dan iklim, angin, blok konteks/OSM.
  3. Massing & envelope: model dasar dan dimensi (outline, IFC/OBJ, arah, ukuran, WWR, kedalaman lantai), parametric
     massing, envelope & sub-frame.
  4. Facade system & components: tipologi & kinetic, **Variation & Optimize lengkap**, komponen fasad (zona tipe),
     add-on global.
  5. Pattern, panel & material: motif & modul, variasi & transformasi panel, material.
  6. Simulation, comfort & optimization (Advanced saja): kenyamanan, model performa detail & ekonomi, optimasi global.
- **Jalur lain** memakai daftar grup datar lama (tanpa section).
- **Facade material** (#010):
  - kartu pilihan berisi swatch tekstur, harga Rp/m² est. dengan sumber (atau "No 2026 price source"), kelas api,
    umur, dan tanda "Not typical for …" bila tidak lazim untuk tipe fasad itu;
  - di bawahnya satu kalimat alasan dan peringatan untuk material terpilih;
  - Quick setup ada di semua jalur; grup Material (section 5) tetap untuk material kedua/split.
- **Variation & Optimize** (#006, #009):
  - zona per pita lantai mengikuti paparan matahari dan angin;
  - semua slider netral secara bawaan; begitu digeser, `S.vx` dibuat dan angka per zona muncul (Performance → kartu
    zona);
  - slider bentuk langsung mengubah preview 2D dan 3D;
  - slider yang hanya mengubah skor diberi keterangan "Changes the score only. Run Optimize this type to change the
    facade.";
  - tombol: Optimize this type (toast menyebut setelan yang berubah), Mixed facade by zone, Remove mixed zones, Turn
    variation off.

### 2.3 Viewport

- 2D / 3D, mode Elevation, Heat, Wind, Runoff, dan layer overlay (Daylight, Glare, Sky view, Sun hours, Surface temp,
  Wind load, Carbon, Worst issue). Layer punya target min/max yang bisa diubah (`envgen_xt`); metrik yang gagal bisa
  dibuka ke Fix metric.
- Layer overlay (#008):
  - digambar sebagai gradasi halus, dengan nilai diinterpolasi antar panel;
  - 3D menampilkan warna yang sama dengan 2D untuk ke-8 tipe fasad;
  - **Colour range: Target scale | This facade**: Target = skala tetap per layer (bawaan); This facade = min–max fasad
    ini, ditulis di samping tombol ("Sky view on this facade: 55 % to 91 %");
  - Worst issue tetap per kategori, dengan intensitas mengikuti seberapa jauh di luar target.
- Klik panel di Elevation untuk transformasi per panel; brush dengan undo/redo.
- **Studio heat, wind & rain** (#005, #011, #015), tombol "Open heat, wind & rain studio" dari 3D Heat, Wind, atau Runoff:
  - tampilan penuh: bidang data dengan kontur, partikel, garis arus 3D, potongan, sun path;
  - slider tanggal dan jam; angin mengikuti bulan desain;
  - **Background: Studio · Site** (#015): Studio (bawaan) = latar gelap polos tanpa rumput, paving, atau pohon; Site =
    langit dari matahari, rumput, paving, pohon (tidak di depan fasad, arah kamera preset). Pilihan disimpan per
    browser; kamera Overview dekat bangunan;
  - bidang data tidak transparan, jadi warnanya sama dengan legenda; garis arus di atasnya lebih tipis;
  - **Studio mode: Heat · Wind · Rain**, dan **Wind from** (8 arah, menyetel angin manual);
  - pembacaan nilai di tab Plan menyebut kelas kenyamanan Lawson;
  - **Rain** (memakai solver angin): pilihan Light 2 / Moderate 7 / Heavy 15 (bawaan) / Very heavy 30 mm/h; garis hujan
    putih miring mengikuti angin; lapisan basah dan limpasan di fasad; genangan di kaki bangunan; judul menyebut curah
    hujan pada fasad (l/m²·h, ISO 15927-3) dan sudut hujan; reduced motion = satu frame diam.
- **Render** (#007, menggantikan "Realistic materials" dari #006): tombol `Render: <preset>` di bilah viewport saat 3D
  tampil membuka popover berisi:
  - preset Off · Fast · Balanced · High (bawaan Off; mengubah satu centang menjadikannya Custom);
  - environment: langit dari matahari desain (bawaan), Overcast, Studio, Golden hour;
  - 10 efek: environment lighting, tone mapping ACES, soft shadows, ambient occlusion, bloom, fog, surface detail,
    daun dan foil tembus cahaya, motion blur, ground reflection.

  Efek hanya berlaku di mode Elevation di luar studio heat, wind & rain; layer data tetap memakai warnanya. Saat kamera digerakkan,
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
  dengan mood environment yang dipilih user (#007). Ringkasan laporan memuat baris Material: harga dan sumbernya,
  kelas api, umur (#010).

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

## 8. Aplikasi iOS (Cek Fasad)

Sumber: #013, #014, #016 (sinkron iCloud belum).

```
Buka pertama kali ── Who are you? (wajib) ── Permissions (Location, Camera; opsional) ── Check
Check (mode sesuai role) ─┬ Quickstart: Location ─ Wall ─ Facade ─ Goal ── Check facade ── Hasil
                          ├ From a photo: Photo ─ Location ─ Wall ── Check facade ── Hasil
                          ├ Compare types: Location ─ Wall ─ Types ── Tabel ── Open ── Hasil
                          ├ Home owner: Is a facade right for my house? ── Show my facade ─ Location ── Hasil (Adjust)
                          └ Design professional: Start from a preset ── Quickstart dengan preset terisi
Hasil tersimpan otomatis di Saved. Settings: role, izin, kurs, preset studio, show onboarding again, hapus semua, versi
```

- **Role** (#014): Home owner (Quickstart, From a photo; penghematan di atas), Design professional (tiga mode),
  Developer (Quickstart, Compare; jumlah unit), Student or lecturer (Quickstart, Compare; rumus terbuka). Bisa diganti
  di Settings tanpa kehilangan desain. Facade partner belum ada (v2).
- **Quickstart:** progress bersegmen di bawah bar navigasi, tab bar disembunyikan.
  - Location: cari 98 kota, lokasi sekarang (koordinat persis), ketuk peta untuk pin, atau isi Latitude/Longitude;
    kota terdekat dipakai untuk iklim; "Use the city centre instead" kembali ke kota.
  - Wall: 8 arah atau kompas, Width (m), Height (m), lantai.
  - Facade: 8 tipe dengan thumbnail elevasi, material yang cocok dengan harga/m²; Design professional melihat chip
    preset studio dan "Save as preset".
  - Goal: nama proyek, 5 goal, jumlah unit untuk Developer.
  - Wall, Facade, dan Goal menampilkan preview 2D/3D. Check facade = Auto-design dengan material dikunci, progress
    dan Cancel.
- **From a photo** (#013 §2): pilih foto atau kamera → mesin membaca dinding, kaca, rangka/louver, tanaman →
  "Show what was read", Close/Partial match (overlap bukaan, ΔE), elemen yang terbaca, koreksi label per kelompok
  warna, tinggi lantai, "Read again" → Location → Wall (ukuran dari foto) → hasil. Foto tidak disimpan.
- **Compare types** (#013 §3): Location → Wall → pilih 2–3 tipe → tabel 7 metrik + penghematan (terbaik dari 16 desain
  per tipe, goal Balanced; terbaik ditandai bintang + "best", tidak ditandai bila sama) → Open menghitung dan
  menyimpan tipe itu.
- **Hasil:** judul = nama proyek (bisa diganti), tipe · material, lokasi. Viewer 2D/3D dengan layer
  Elevation/Heat/Wind/Runoff, legenda, full screen. "Not validated yet" membuka How we calculate. 7 metrik Pass/Fail
  dengan goal; penghematan Rp/tahun, payback, kWh. Balance all metrics (#012). Export: PDF report, Client brief (Design
  professional), OBJ, teks. Tambahan per role (#016):
  - Home owner: **Monthly** (tenor 12/24/36/60 bulan, bunga, cicilan vs hemat per bulan, "Payback at your rate") dan
    **Adjust** (arah dinding, lebar, tipe → "Update my facade" menghitung ulang desain yang sama);
  - Developer dan Design professional: **Certification** (GREENSHIP EEC P2, Green Mark 2021, EDGE energi; indikatif);
  - Developer: stepper jumlah unit, tersimpan per desain;
  - How we calculate → **Learn step by step** (32 langkah, alasan per grup; ditonjolkan untuk Student or lecturer).
- **Pre-qualifier** (Home owner): 4 pertanyaan Yes/No, satu kalimat saran, lalu "Show my facade" → Location → hasil
  (dinding barat bila kena sinar sore). Jawaban tetap di perangkat.
- **Saved:** semua cek, terbaru dulu, cari, geser untuk hapus. Developer: Select → centang desain → "Summary of N"
  (total hemat dan kWh × unit, OTTV rata-rata tertimbang, desain lolos per metrik, payback, ekspor CSV).
- **iPad:** tab menjadi sidebar (Check, Saved, Settings); hasil dua kolom (viewer kiri, metrik kanan).
