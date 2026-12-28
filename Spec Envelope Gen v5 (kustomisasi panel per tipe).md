# Spec Envelope Gen v5: kustomisasi panel per tipe (Variation & Optimize)

Tanggal: 28 Des 2026. Sumber: `Roadmap Kustomisasi Panel Fasad (Envelope G Alpha).docx` (Dec 28, 2026, oleh jodd).
Status: **dikerjakan langsung, tanpa feature flag** (keputusan user 28 Des 2026). User deploy sendiri ke Vercel dan akan
kembali kalau ada kesalahan. Bagian "Asumsi" di bawah dipakai sampai teman user menjawab "Pertanyaan terbuka".

## Prinsip

- **Desain lama tidak berubah angkanya.** Semua parameter baru ada di satu objek opsional `S.vx`. Kalau `S.vx` tidak ada,
  hasilnya bit-exact seperti sebelumnya (golden parity 493 skenario tetap jadi penjaga). Ini bukan feature flag: semua
  fitur langsung tampil di UI, hanya nilai bawaannya netral sampai user (atau optimizer) menggesernya.
- Empat prioritas roadmap jadi kriteria di semua tipe: (1) massing halus, (2) estetika/realisme, (3) utilitas
  (termal, daylight, energi, air), (4) firmitas (faktor keamanan ditampilkan sebagai metrik).
- Semua angka firmitas dan biaya baru diberi label **estimate** (konsisten dengan "Model notes & validation").

## Mesin bersama (fase 1)

Polanya sama di 8 tipe, jadi dibangun sekali di `src/core/variation/`:

| Modul | Isi |
| --- | --- |
| `zones.ts` | Profil zona vertikal fasad (1–8 pita, bawaan = jumlah lantai, maks. 8). Per zona: tinggi tengah `t`, skala lebar dari taper/setback, **azimut efektif** (twist memutar normal fasad per ketinggian), **paparan matahari** (orientasi efektif × bayangan blok konteks × bayangan diri dari wave/bow) dan **tekanan angin** per ketinggian (power law, Cp, diskon massing). |
| `smooth.ts` | Penghalusan transisi antar-zona: kernel Gaussian dengan lebar dari slider "Transition smoothing" (0 = tangga tajam, 100 = kurva halus). Spline monoton untuk interpolasi di dalam zona (dipakai geometri). |
| `firmitas.ts` | Faktor keamanan (kapasitas/beban) per tipe dan per zona, target bawaan 1,5. Ditampilkan sebagai metrik dengan status lulus/gagal, tidak memblokir. |
| `evaluate.ts` | Evaluasi per zona: parameter tipe dimodulasi oleh paparan zona (slider "Massing response"), fisika tipe (`PH`) dijalankan per zona, lalu digabung: shading diberi bobot paparan matahari × luas (zona yang terang lebih berpengaruh), U diberi bobot luas, PV dijumlah dengan iradiasi per zona. Hasil per zona disimpan di `M.zones`. |
| UI | Grup **Variation & Optimize** di panel tipe: slider bersama (zona, massing response, smoothing, target safety factor) + slider khusus tipe + tombol **Optimize this type**. Kartu **Per-zone results** di Insights. |

Aturan evaluasi: dengan `vx` ada tetapi semua slider netral (massing response 0, nilai tipe = nilai global), hasilnya sama
dengan desain lama (diuji unit test, toleransi 1e-9).

## Per tipe (ringkas, detail di roadmap)

| Tipe | Parameter baru `vx` | Masuk ke |
| --- | --- | --- |
| Perforated | zona gradien 1–4, gradien ikut orientasi, blend motif A/B + motif B, margin ligamen min 5–30 %, bobot DGP, ritme estetika | geometri (`dens`), optimizer, firmitas ligamen vs angin per ketinggian |
| Kinetic | blend musiman, ambang auto-flatten (m/s), zona kontrol 1–8 ikut lantai massing, bobot energi aktuator, easing gerak, penyelarasan antar-zona | pose louver, animasi hari, energi aktuator, kelelahan aktuator |
| DSF | lebar rongga ikut massing + rentang min–maks, jadwal damper musiman, interval fire-stop (Multi-Story), sudut slat blind, bobot stack-effect, bobot akustik | fisika DSF per zona, firmitas angkur |
| BIPV | jarak antar-baris (self-shading), bobot yield vs shading, derating suhu, VLT thin-film, mismatch loss, tampilan all-black/bicolor | yield per zona, objective `M.net`, firmitas uplift rel |
| Origami | variasi lipatan 4–12 per modul ikut kurvatur, DOF single↔multi, bobot fatik, rasio PV-on-facet, balance blok N/E/S/W | fisika & geometri lipatan per zona, firmitas crease |
| Green wall | campur spesies, bobot air, deciduous↔evergreen, bobot maintenance, prioritas retensi hujan; irigasi dalam L/m²·hari dari iklim | ET per zona, biaya air di Savings, firmitas beban substrat basah |
| Egg-crate | kedalaman sirip per orientasi N/E/S/W, bobot pantulan light-shelf, penalti estetika eksplisit, bobot biaya bracket | kedalaman per zona/orientasi, firmitas bracket |
| ETFE | jadwal switchable, margin tekanan vs blower, horizon degradasi UV, bobot view-clarity, penalti akustik, redundansi blower | fisika ETFE dinamis, skenario pressure-loss, firmitas cable-net |

## Lintas fitur (fase 6)

- **Optimizer per tipe:** `runOptimize` menambahkan parameter `vx` tipe aktif ke pencarian kontinu; objective ditambah
  bobot dari slider tipe (DGP, yield, air, akustik, view, biaya) dan penalti jika safety factor < target.
- **Compare:** "Massing-aware vs baseline" untuk tipe aktif (sama tipe, `vx` vs tanpa `vx`).
- **Savings:** biaya air irigasi (green), energi aktuator (kinetic/ETFE blower), PV (BIPV/origami) masuk otomatis.
- **Library:** preset per tipe disimpan bersama konteks (iklim, orientasi, massing).
- **Export:** JSON/CSV menambah tabel zona (tinggi, lebar, azimut efektif, parameter per zona, safety factor); DXF
  menambah layer `ZONES`.
- **Realistic preview:** material PBR (metalness/roughness + environment) di viewport 3D, toggle.

## Fase

1. Mesin bersama + UI grup + kartu per zona + tes. 
2. Perforated + Kinetic.
3. BIPV + Egg-crate.
4. DSF + Green wall.
5. Origami + ETFE.
6. Lintas fitur (optimizer, Compare, Savings, Library, Export, realistic preview).
7. Mixed Facade (menunggu jawaban pertanyaan 1; saat ini sudah ada "Facade type zone" dari v2).

Setiap fase: unit test, e2e Chrome, golden parity, `vite build`. Tidak ada commit (user commit sendiri).

## Asumsi sementara (sampai dijawab)

- A1. Satuan "margin aman angin sebelum auto-flatten" Kinetic dibuat **m/s (5–30)**, bukan kPa.
- A2. "Musim dingin ↔ panas" di daerah tropis (|lintang| < 23,5°) dibaca **musim kemarau ↔ hujan**; di luar tropis tetap dingin ↔ panas.
- A3. "Menghadap selatan" (BIPV) dibaca **menghadap ekuator** (utara untuk lokasi di selatan khatulistiwa).
- A4. Target safety factor bawaan **1,5**, bisa diubah 1,0–3,0. Hanya peringatan, tidak memblokir.
- A5. Kapasitas material (tegangan izin aluminium, baja, kaca, ETFE, angkur) dari nilai buku teks umum, diberi label estimate.
- A6. "Per zona" = pita lantai vertikal (maks. 8). "Per orientasi" memakai mode 360° (`env360`) yang sudah ada.
- A7. Harga air irigasi bawaan 1 $/m³ (bisa diubah di Savings).
- A8. Mixed Facade memakai fitur "Facade type zone" yang ada, ditambah transisi halus antar-zona tipe; ditunda ke fase 7.

## Pertanyaan terbuka (untuk teman user / penulis roadmap)

Lihat jawaban di chat 28 Des 2026; daftar lengkap disalin di sini supaya bisa dicentang.

1. Mixed Facade: ringkasan menyebut mode "Mixed Facade", "rencana optimizer lintas tipe" dan "prioritas implementasi 6 tipe baru", tapi isinya tidak ada di docx. Ada lanjutan dokumennya?
2. Kinetic: "Margin aman angin 0–30 kPa", maksudnya kecepatan angin (m/s) atau tekanan (Pa)? 30 kPa jauh di atas beban angin fasad biasa (0,5–3 kPa).
3. ETFE: "Margin aman tekanan vs kegagalan blower 100–300 Pa", maksudnya tekanan minimum yang harus dijaga saat blower mati, atau cadangan di atas hisapan angin?
4. Musim: untuk proyek tropis (Indonesia), "musim dingin ↔ panas" diganti kemarau ↔ hujan?
5. Firmitas: target safety factor berapa (1,5? mengikuti SNI 1727/ASCE 7?), dan cukup peringatan atau harus menghalangi optimizer?
6. Sumber kapasitas material: boleh pakai nilai umum buku teks (diberi label estimate), atau ada data supplier?
7. "Per zona" itu per lantai, per pita massing (bawah/atas setback), atau per sisi orientasi?
8. Egg-crate "kedalaman per orientasi N/S/E/W": aplikasi memodelkan satu fasad; per orientasi hanya berlaku di mode 360°. Setuju?
9. BIPV "menghadap selatan": maksudnya menghadap ekuator (utara untuk belahan bumi selatan)?
10. Green wall: harga air (PDAM/m³) dan biaya maintenance per m², ada angka acuan?
11. Kinetic/ETFE: daya aktuator per blade (W) dan daya blower per m² cushion, ada angka acuan?
12. ETFE "skor view-clarity": cukup heuristik dari jumlah lapisan + fritting (dikalibrasi ke peringkat studi Nottingham), atau ada metrik spesifik?
13. Akustik: perlu input tingkat bising luar (dB) per proyek, atau cukup bandingkan Rw antar tipe?
14. Library "sesuai fungsi ruang": aplikasi belum punya field fungsi bangunan (kantor/hunian/sekolah). Perlu ditambah?
15. Export "siap fabrikasi": koordinat dalam bidang fasad datar (seperti DXF sekarang) atau 3D setelah warp massing? Satuan mm?
16. Realistic preview (PBR): cukup di viewport 3D, atau juga di gambar laporan/ekspor?
17. Bobot optimizer per tipe vs pilihan "What matters most?" (goal): mana yang menang kalau bertentangan?
18. Urutan prioritas kalau waktu terbatas: tipe mana yang paling penting duluan?

## Status implementasi (28 Des 2026)

Fase 1–7 selesai (Fase 7 Mixed Facade dikerjakan setelah keputusan 28 Des, lihat bawah). Tidak ada commit (user commit sendiri).

| Fase | Isi | Berkas utama |
| --- | --- | --- |
| 1 | `S.vx`, profil zona (eksposur, angin per ketinggian, kurvatur), smoothing, safety factor, evaluasi per zona, grup **Variation & Optimize**, tombol **Optimize this type**, kartu **Per-zone results** (di halaman Performance, karena tab Insights di aplikasi isinya analisis ML) | `src/core/variation/{params,zones,smooth,firmitas,typology,base,optimize}.ts`, `features/design/VariationOptimize.tsx`, `features/performance/ZoneCard.tsx` |
| 2 | Perforated: densitas per zona, gradien multi-zona dan ikut orientasi, motif B, ligamen minimum, batas safety per zona (opsional), baris ikut lantai. Kinetic: zona kontrol, profil musiman (louver tetap), auto-flatten, easing animasi, energi dan siklus aktuator | `variation/perf.ts`, `variation/kin.ts`, `geometry/facade.ts`, `physics/kinetic.ts` |
| 3 | BIPV: jarak baris, derating suhu, VLT thin-film, mismatch, tampilan modul. Egg-crate: kedalaman per sisi N/E/S/W, baris heaviness/bracket/hemat energi | `variation/hooks.ts` |
| 4 | DSF: fire-stop, musim buffer tertutup, sudut slat, kecocokan modul kaca, peringatan multi-storey tanpa fire-stop. Green: campur climber, deciduous, air irigasi L/m²·hari + biaya. Optimizer memilih sistem/grid/ventilasi/teknologi dulu | `variation/hooks.ts`, `variation/optimize.ts` |
| 5 | Origami: lipatan per kurvatur (maks. `orFmax`), DOF, jadwal musiman, PV di facet, bias blok atas/bawah/kiri/kanan, siklus crease. ETFE: middle-layer switchable, gradien fritting, bentang cushion, cadangan tekanan, blower cadangan, penuaan UV, view-clarity, Rw | `variation/hooks.ts` |
| 6 | Compare (**Variation vs baseline**, plus tipe pelengkap), Savings (air, aktuator, PV dihitung saat variasi aktif), Library (nama varian bertipe + **Use as preset**), Export (tabel zona di JSON/CSV, layer DXF `ZONES`, mm), **Realistic materials** (PBR, environment map) di 3D | `features/compare/VariationCompare.tsx`, `features/report/savings.ts`, `state/actions.ts`, `core/export/formats.ts`, `render/viewport3d.ts` |

Catatan dan batasan:
- Label sisi egg-crate N/E/S/W dipilih dari azimut efektif zona; di mode 360° tiap sisi otomatis memakai kedalamannya. Penghalusan kedalaman di sudut pertemuan dua sisi belum digambar di 3D.
- ~~Lebar rongga DSF dan jumlah lipatan origami per zona belum tergambar di 3D~~ — selesai 28 Des: kulit kaca DSF digambar per lantai pada rongganya sendiri (outline bebas tetap satu bidang); kelopak origami dikelompokkan per jumlah lipatan.
- ~~Model hourly kinetic memakai satu sudut~~ — selesai 28 Des: `kinHour` memakai sudut per zona dan auto-flatten seperti mode instan/tahunan (`kinHourVx`).
- Semua angka firmitas, aktuator, blower, view-clarity dan Rw ETFE berlabel estimate.
- Tes: `tests/unit/variation*.test.ts` (6 berkas), e2e "variation & optimize" dan "compare shows variation".

## Keputusan (28 Des 2026, dijawab berdasarkan riset; user: "jawab sendiri, harus bisa dibuktikan, tidak menimpa fitur lama, terintegrasi")

| No | Keputusan | Dasar / sumber | Di kode |
| --- | --- | --- | --- |
| 1 | **Mixed Facade = tipe per pita lantai**, ditulis sebagai komponen "Facade type zone" (v2) ber-id `mix-…`. Semua tipe dievaluasi sekali dengan zona; tiap pita memilih tipe dengan skor terbaik di zonanya (matahari yang masuk × paparan zona, PV, biaya, daylight, safety factor), pita tunggal bergain kecil digabung ke tetangga, dan hasil dipakai hanya kalau skor komposit naik. Kalau semua pita memilih tipe yang sama, aplikasi menyarankan ganti tipe (tidak dicampur). Komponen buatan user tidak disentuh. | Model komposit v2 yang sudah ada (`zoneParts`, `blendMetrics`). "Optimizer lintas tipe" = Optimize this type + Mixed facade + Compare semua tipe. | `variation/mixed.ts`, tombol **Mixed facade by zone** / **Remove mixed zones** |
| 2 | Ambang auto-flatten kinetic dalam **m/s** (5–40). | 30 kPa setara angin ±220 m/s, jadi tidak mungkin dimaksudkan sebagai tekanan. | `knFlat` |
| 3 | Tekanan ETFE = **cadangan di atas hisapan angin** (100–300 Pa). Tekanan internal tipikal 250–300 Pa. | [Architen ETFE](https://architen.com/?p=1655), [Architen datasheet](https://www.scribd.com/document/720060085/Architen-ETFE-Data-Sheet-AHU) | `etBlow`, firmitas ETFE |
| 4 | Lintang < 23,5°: **kemarau ↔ hujan** (musim "panas" = matahari dekat zenit). Di luar tropis: panas ↔ dingin. | Deklinasi matahari dari posisi matahari. | `variation/kin.ts` `hotness` |
| 5 | Target safety factor **1,65** (diubah dari 1,5): faktor ASD untuk leleh di Aluminum Design Manual 2020. Hanya peringatan, optimizer diberi penalti. | [ADM 2020 contoh ASD, Ω = 1,65 leleh / 1,95 putus](https://skyciv.com/wp-content/uploads/2026/04/ADM2020AluminumMemberDesignReport_Example_ASD.pdf) | `sfT` |
| 6 | Kapasitas = **kekuatan karakteristik** (dibagi target): aluminium 6063-T6 172 MPa (25 ksi), baja 250 MPa (A36), kayu C24 24 MPa (EN 338), GFRC 10 MPa (ujung bawah 10–16 MPa; desain lama ±6 MPa), terracotta 8 dan HDPE 20 MPa (estimasi), film ETFE 20 MPa (uji creep 8–12 MPa). Semua berlabel estimate. | [Aluminum Association Tabel 11.1](https://www.aluminum.org/sites/default/files/2022-12/Table_11.1.pdf), [GFRC](https://pmc.ncbi.nlm.nih.gov/articles/PMC8400999/table/materials-14-04428-t009), [ETFE creep UCL 2024](https://discovery.ucl.ac.uk/10205193/1/2024_ConstBuildMat_NonlinearViscoelasticEFTE.pdf) | `variation/firmitas.ts` `STRENGTH_MPA`, `ETFE_MPA` |
| 7 | Zona = **pita lantai, maksimal 8**. | Sesuai roadmap "per lantai/zona". | `zones` |
| 8 | Kedalaman egg-crate per sisi berlaku untuk sisi yang dihadapi fasad; di mode 360° tiap sisi memakai nilainya sendiri. | Aplikasi memodelkan satu fasad + mode 360°. | `sideDepth` |
| 9 | BIPV "selatan" = **menghadap ekuator**. Ini otomatis lewat paparan zona dari lintasan matahari, tanpa arah keras. | Geometri matahari. | `zones.ts` |
| 10 | Harga air bawaan **1,4 $/m³** (PAM Jaya K III Rp 21.500–23.000/m³ ÷ Rp 16.000). Maintenance green wall: slider opsional (0 = estimasi model lama); acuan literatur €50–150/m²·th untuk sistem menempel dinding. | [Republika 2025](https://news.republika.co.id/berita/stetln487/tarif-pam-naik-hingga-71-persen-penghuni-apartemen-mengeluh), [fassadengruen.de](https://www.fassadengruen.de/en/cost-comparison.html) | `waterP`, `grMaintC` |
| 11 | Aktuator kinetic 0,5 Wh/gerak + standby 1,5 W per grup (estimasi; tidak ada data publik per gerak). Blower ETFE 60 W per unit per ±1000 m². | [Architen](https://architen.com/?p=1655), [Makmax](https://architectureanddesign.com.au/suppliers/makmax-australia/makmax-etfe-capability), [LINAK](https://www.linak.com/ind-ohe/solar-shading/louvres) (kualitatif) | `ACTUATOR`, baris "Blower electricity" |
| 12 | View-clarity ETFE = skor heuristik (lapisan, fritting, middle layer switchable). Urutannya dikalibrasi ke Flor dkk. 2021 (kaca bening terbaik, cushion switchable terburuk). | [Flor dkk., Energy & Buildings 231 (2021)](https://nottingham-repository.worktribe.com/output/4967374) | baris "View clarity" |
| 13 | Akustik: input opsional **bising luar dB(A)** dan **fungsi bangunan**. Bising dalam = luar − Rw komposit (dinding 45 dB + kaca 30/33/35 dB, atau Rw tipe: DSF dari model, ETFE ±8 dB). Target: kantor 40, hunian/sekolah/RS 35, retail 45 dB(A). | ETFE ±8 dBA ([Architen acoustic](https://www.architen.com/products/architen-acoustic/), [KU Leuven](https://lirias.kuleuven.be/4160994)). Target = nilai desain umum (estimate; nilai SNI 03-6386-2000 belum terverifikasi daring). | `variation/acoustic.ts`, `noise`, `use` |
| 14 | **Fungsi bangunan** ditambah sebagai `vx.use`: target bising + tag nama varian Library. Tidak mengubah fisika lama. | — | `use` |
| 15 | Export fabrikasi = **bidang fasad datar dalam mm** (panel difabrikasi datar). Geometri 3D setelah massing tetap di OBJ/IFC yang sudah ada. | Konsisten dengan DXF lama. | `zoneTable`, DXF `ZONES` |
| 16 | PBR cukup di **viewport 3D**. "Save image" 3D otomatis ikut mode realistic; gambar laporan tetap elevasi 2D. | — | `setRealistic` |
| 17 | **Goal ("What matters most?") tetap tujuan utama**; bobot per tipe ditambahkan di atasnya. | Skor optimizer = skor lama + goalBonus + bobot − penalti. | `weightTerms` |
| 18 | Semua tipe dikerjakan (user: waktu tidak terbatas). | — | — |

## Sidebar mode Manual (28 Des 2026)

Permintaan user: Variation & Optimize tiap tipe tampil di Quick setup saat memilih tipe, dan sidebar mode **Manual control** diringkas dari 17 panel menjadi 6 section tanpa menghapus fitur. Mengikuti `design.md` (accordion tanpa emoji/ikon di judul, permukaan padat, garis tipis) dan skill no-ai-slop untuk teks.

| Section (id) | Isi (sub-grup, id lama dipertahankan) |
| --- | --- |
| Quick setup & presets (`g-quick`) | Tipe fasad, **Variation & Optimize ringkas** (`g-vx-quick`: massing response, smoothing, slider tipe, Optimize this type, Mixed facade, tombol "All variation settings"), goal, kaca, scope, Auto-design, Compare all 8 types, ringkasan, presets |
| Site, climate & context (`g-site`) | Location & climate (`g-loc`), Wind (`g-wind`), Context blocks (`g-ctx`) |
| Massing & envelope (`g-massenv`) | Base model & dimensions (`g-base`: outline/IFC/OBJ, arah fasad, lebar, tinggi, WWR, kedalaman lantai), Parametric massing (`g-massing`), Envelope & sub-frame (`g-bld`) |
| Facade system & components (`g-system`) | Typology & kinetic settings (`g-type`, + sun-tracking angle), Variation & Optimize lengkap (`g-vx`), Facade components (`g-comp`), Global add-ons (`g-addons`) |
| Pattern, panel & material (`g-pattern`) | Motif & module (`g-motif`), Variation & transforms (`g-var`, berisi anchor `g-xform`), Material (`g-mat`) |
| Simulation, comfort & optimization (`g-sim`) | Comfort & assumptions (`g-comfort`), Detailed performance & economics (`g-perf`), Global optimization (`g-opt`: Optimize for performance, bobot estetika/gambar, Shuffle seed) |

- Hanya path `manual`; path lain (quick, site, precedent, compare, import) tetap tata letak lama.
- `<details>` native tidak eksklusif (guide modern-web-guidance `accordion`); penanda buka/tutup di depan judul; animasi `::details-content` hanya bila tidak `prefers-reduced-motion`.
- `revealGroup(id)` membuka grup beserta section induknya (dipakai Help "Show me" dan tombol "All variation settings"); e2e memakai helper `openGroup`.
- Kedua salinan Variation (Quick setup dan section 4) terikat ke state yang sama dan judulnya ikut tipe aktif.
- Bug lama diperbaiki: catatan "0° = closed, 90° = open" kini hanya untuk kinetic.
