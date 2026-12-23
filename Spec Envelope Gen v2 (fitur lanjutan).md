# Spec Envelope Gen v2 (fitur lanjutan)

Dec 23, 2026 · @Brian Chang

> **Catatan (Dec 23, 2026):** semua fase v2 selesai. Perubahan berikutnya (peningkatan fasad eksisting, katalog, savings, export, dan prompt terpilih dari dokumen 12 prompt) diatur di `Spec Envelope Gen v3 (peningkatan fasad eksisting & deliverable klien).md`.

## Ringkasan

Spec ini mengatur perubahan setelah porting React + TypeScript selesai. Spec porting (`Spec porting Envelope Gen ke React TypeScript.md`) tetap menjadi acuan v1: paritas penuh dengan HTML lama, dijaga golden test. Semua yang ada di sini adalah **v2** dan sengaja boleh keluar dari perilaku HTML lama.

Lima perubahan:

1. **Precedent dari gambar, berbasis bentuk.** Foto fasad dibaca strukturnya (solid/void, grid, elemen seperti sirip dan louver, bentuk bukaan), lalu dibangun ulang sebagai fasad yang boleh **menggabungkan beberapa tipe**, dengan warna dan bukaan semirip mungkin dengan foto.
2. **Perbaiki metrik yang gagal.** Klik kartu metrik yang gagal, lalu app terus mencari parameter sampai metrik itu lolos, tanpa mengganti tipe fasad. Prosesnya terlihat sebagai grafik naik-turun, dan user bisa meminta opsi lain.
3. **Hapus tab Cities.**
4. **Visualisasi 3D angin dan panas** seperti AeroBIM (`aerobim.html` dan video referensi): bidang kecepatan angin berwarna, partikel/garis alir, potongan, dan peta panas permukaan.
5. **Ground truth di Performance:** subtab baru yang merinci rumus dan nilai antara dari model fisika yang sudah ada.

Prinsip v2:

1. **Desain satu tipe tetap sama angkanya dengan v1.** Golden test v1 tetap harus lolos untuk semua desain yang tidak memakai fitur v2.
2. **Fitur baru menandai dirinya.** Angka yang berasal dari model baru (gabungan tipe, solver angin) diberi label sumbernya, supaya tidak tercampur dengan angka model lama.
3. **Jujur soal batas.** Dari satu foto 2D, kedalaman tidak bisa diukur. App menampilkan tingkat kemiripan dan apa yang ditebak.
4. **UI tidak boleh membeku.** Pembacaan gambar, pencarian metrik, dan solver angin berjalan di Web Worker dengan progress dan tombol batal.

## Ruang lingkup

**Termasuk**

- Pipeline baru pembacaan gambar (struktur, elemen, bentuk bukaan, warna) dan model data fasad gabungan.
- UX pencarian metrik sampai lolos, dengan grafik dan opsi alternatif.
- Penghapusan halaman Cities dari navigasi.
- Solver angin lattice Boltzmann di worker, visualisasi 3D angin dan panas di viewport.

**Tidak termasuk**

- Rekonstruksi kedalaman otomatis dari foto (fotogrametri atau model AI eksternal). Kedalaman diisi nilai bawaan per elemen dan bisa diubah user.
- Ekspor case OpenFOAM (ada di AeroBIM, belum diminta).
- Backend. Semua tetap berjalan di browser.

## 1. Precedent dari gambar berbasis bentuk

### Masalah sekarang

Pencocokan gambar v1 (port dari HTML) hanya membaca persentase bukaan, statistik bentuk bukaan rata-rata, dan warna. Hasilnya lalu dipetakan ke **satu motif dan satu tipe fasad**. Akibatnya, foto fasad dengan sirip lengkung dan jendela grid dibaca sebagai "Mixed random mosaic" dengan kemiripan pola 10–13%.

### Perilaku yang diinginkan

User memasukkan foto fasad. App:

1. memisahkan **solid dan void** (dinding/sirip vs kaca/bukaan);
2. membaca **struktur**: ritme kolom/bay dan garis lantai;
3. mengenali **elemen** dan bentuknya: sirip vertikal (lurus atau lengkung), pita louver horizontal, kisi egg-crate, panel berlubang, lipatan origami, tanaman, kaca double-skin;
4. memilih **tipe fasad untuk tiap elemen** dan menggabungkannya bila perlu, misalnya sirip lengkung (egg-crate/fin) + pita louver (kinetic) + kaca;
5. membangun ulang **bukaan per panel dan warna** sesuai foto;
6. menampilkan **skor kemiripan** dan perbedaannya.

Contoh dari foto referensi (fasad terakota dengan sirip lengkung): hasil yang diharapkan adalah sirip vertikal tebal berwarna terakota dengan ujung atas melengkung, jendela grid dengan rangka merah, dan pita louver horizontal di tengah tiap lantai. Bukan mosaik acak.

### Pipeline

| Tahap | Isi | Catatan |
| --- | --- | --- |
| 1. Persiapan | Crop area fasad; koreksi perspektif 4 titik (opsional); skala dari tinggi lantai yang diisi user (default dari parameter bangunan) | Foto miring adalah sumber error terbesar |
| 2. Segmentasi warna | k-means di ruang Lab (sudah ada di v1), jumlah cluster otomatis atau manual | Dipakai ulang dari `core/image/match.ts` |
| 3. Label cluster | Tiap cluster diberi label otomatis: *solid*, *kaca*, *rangka*, *louver*, *tanaman*. User bisa mengoreksi dengan klik cluster | Koreksi user disimpan dan dipakai ulang saat re-match |
| 4. Struktur | Profil proyeksi tepi vertikal/horizontal + autokorelasi → lebar bay, tinggi lantai, offset | Menghasilkan grid yang sejajar dengan grid panel app |
| 5. Elemen | Komponen terhubung per label, diklasifikasi dengan deskriptor bentuk: rasio aspek, orientasi, keterulangan, kecembungan, profil kontur (lurus/lengkung/zigzag) | Aturan eksplisit, bisa diuji; tanpa model AI eksternal |
| 6. Pemetaan tipe | Tiap kelompok elemen → tipe fasad + parameternya (lihat tabel di bawah) | Satu foto bisa menghasilkan beberapa komponen |
| 7. Rekonstruksi | Bukaan per panel dari mask (memakai override panel `S.ov` yang sudah ada), warna per komponen dari median warna cluster, material dari material library terdekat (ΔE) | Warna tampilan = warna foto; sifat fisik = material terdekat |
| 8. Penyempurnaan | Optimasi lokal parameter komponen untuk memaksimalkan kemiripan (IoU mask + ΔE warna) | Memperluas `ridgeRefine` v1 |
| 9. Laporan | Skor kemiripan per aspek, gambar beda (merah = tidak cocok), daftar elemen yang dikenali dan yang ditebak | Termasuk peringatan perspektif dan bayangan |

### Pemetaan elemen ke tipe fasad

| Elemen di foto | Tipe/komponen | Parameter yang diturunkan |
| --- | --- | --- |
| Sirip vertikal berulang (lurus) | Fin (bagian dari `perf`/egg-crate) | Jarak, lebar, kedalaman (default), warna |
| Sirip vertikal dengan ujung/profil lengkung | Fin berprofil (komponen baru) | Profil kontur (kurva), lebar, warna |
| Pita bilah horizontal | Louver (`kin`, statis atau kinetik) | Jarak bilah, tinggi pita, posisi per lantai |
| Kisi horizontal + vertikal | Egg-crate | Ukuran sel, kedalaman |
| Panel dengan lubang kecil berulang | Perforated (`perf`) + motif | Motif, open area, ukuran modul |
| Pola lipatan diagonal | Origami | Sudut lipat, bukaan |
| Area hijau | Green facade | Cakupan, LAI default |
| Kaca polos penuh di depan kaca lain | Double-skin (`dsf`) | Ditebak; ditandai "perkiraan" |
| Panel gelap seragam bergaris sel | BIPV | Cakupan |
| Bantal transparan/bermotif | ETFE | Frit |

### Model data fasad gabungan

v1 memakai satu `S.ftype`. v2 menambah daftar komponen tanpa mengubah arti parameter lama:

```ts
interface FacadeComponent {
  id: string;
  type: FacadeType | 'fin' | 'finProfile' | 'louverBand';
  region: { bays: [number, number] | 'all'; floors: [number, number] | 'all'; band?: [number, number] }; // band: posisi vertikal di dalam lantai, 0–1
  params: Record<string, number | string>;
  color?: string; // warna tampilan dari foto (hex)
  source: 'image' | 'user';
}
// DesignParams v2: components?: FacadeComponent[]   (kosong/undefined = desain v1 satu tipe, angka identik v1)
```

- **Render:** tiap komponen digambar sebagai lapisan geometri sendiri di 3D, elevasi 2D, potongan, dan ekspor (OBJ/DXF/SVG).
- **Fisika:** desain tanpa komponen dihitung persis seperti v1. Desain dengan komponen memakai model gabungan: shading dari semua komponen digabung per panel (faktor bayangan dikalikan per jam/arah), lalu OTTV, daylight, dan glare dihitung dari panel hasil gabungan. Fisika khusus tiap tipe ikut dihitung sesuai luas komponennya (BIPV tetap menghasilkan listrik, green facade tetap mendinginkan, double-skin tetap memberi efek rongga, dan seterusnya). Angka diberi label "composite model".
- **Edit:** komponen bisa dipilih, diubah parameternya, disembunyikan, atau dihapus di panel baru "Facade components".
- **Library dan ekspor JSON** menyimpan `components`. Varian lama tanpa `components` tetap terbuka apa adanya.

### Catatan implementasi (Dec 23, 2026)

- **Zona "Bare glazing (no screen)"** (`type: 'none'`): fasad tanpa layar perforasi. Bukaan dan warnanya diambil langsung dari foto sebagai grid klaster warna (resolusi foto, maksimal 480 px per sisi; `params.mask`, `params.palette`, `params.glassSet`). Fisikanya memakai desain dasar tanpa layar (`oavg = 1`) dengan WWR dari masker.
- **Komponen aksesori:** sirip (`fin`, profil lurus/lengkung, posisi eksplisit `xs` dari foto atau jarak seragam), pita louver (`louver`), grid rangka jendela (`frame`). Bayangannya digabung ke `block` lewat satu suku perkalian tambahan, jadi desain tanpa komponen tetap identik bit per bit (golden Chrome lolos).
- **Zona tipe fasad** (`screen` + tipe): dihitung sebagai desain sendiri lalu metrik dicampur per luas. Di 3D digambar dengan clipping plane per persegi, di 2D digambar di kanvas terpisah lalu ditempel per zona.
- **Pembacaan foto** (`core/image/precedent.ts`): k-means di ruang Lab; label klaster relatif terhadap warna dinding dominan (kaca = lebih gelap dan netral, atau lebih biru; rangka = klaster non-kaca yang banyak berbatasan dengan kaca; tanaman = hijau). Sirip hanya dibuat bila pilar melengkung (gradasi cahaya) atau warnanya beda dari dinding; pilar dinding biasa tetap dinding.
- **Kemiripan** diukur terhadap segmentasi foto itu sendiri (bukan anotasi manual): IoU solid/void dan ΔE median.
- **Set uji:** 8 foto CC0 dari Openverse (rawpixel, Flickr), dipotong ke bagian paling tampak depan, plus 1 foto dari user (hanya 1 foto fasad yang tersedia). Hasil: 8 dari 9 lolos; foto bata Amsterdam gagal (IoU 0,75) karena pilar batanya terbaca sebagai sirip.

### Batas yang ditampilkan ke user

- Kedalaman sirip/louver tidak terlihat dari depan, jadi diisi nilai bawaan dan ditandai "assumed depth". User bisa mengubahnya.
- Bayangan dan pantulan di foto bisa salah dibaca sebagai bukaan. Ada tombol "Invert" dan koreksi label cluster.
- Target kemiripan "sama persis" diukur dari tampak depan: IoU mask solid/void dan ΔE warna, bukan bentuk 3D.

### Kriteria penerimaan

- Dengan set uji foto fasad referensi (foto dari user + 8 foto bebas lisensi; sumber dan lisensi dicatat di `tests/image/README.md`): IoU mask solid/void tampak depan ≥ 0,85 dan median ΔE warna ≤ 10 untuk minimal 8 foto.
- Foto terakota referensi menghasilkan minimal: sirip vertikal berprofil lengkung + grid jendela + pita louver.
- Proses selesai < 5 detik untuk foto 1.000 px di laptop menengah, berjalan di worker, bisa dibatalkan.
- Golden test v1 tetap lolos (desain tanpa `components`).

## 2. Perbaiki metrik yang gagal

### Perilaku sekarang

Di HTML lama dan v1, kartu metrik di Performance bisa diklik. App menjalankan satu putaran pencarian (`optimizeMetric`: 36 kandidat acak di sekitar nilai sekarang) pada parameter WWR, overhang, sirip, kedalaman sirip, panel, dan albedo (atau parameter kinetik untuk tipe `kin`). Tipe fasad, motif, material, dan massa tidak diubah. Satu putaran sering belum cukup untuk lolos. User juga tidak tahu bahwa mereka bisa mengulang, dan kartu "Results at a glance" di Design belum bisa diklik.

### Perilaku yang diinginkan

1. **Kartu yang gagal bisa diklik** di dua tempat: "Results at a glance" (Design) dan kartu metrik di Performance. Kartu gagal menampilkan aksi yang jelas, misalnya "Find a passing option →".
2. **Pencarian berulang sampai lolos.** Putaran `optimizeMetric` dijalankan berturut-turut, tiap putaran mulai dari kandidat terbaik sebelumnya. Batas putaran diatur user di panel pencarian (1–30, default 10). Pencarian berhenti bila:
   - metrik lolos target; atau
   - batas putaran tercapai (default 10 putaran ≈ 360 evaluasi, bisa diubah user); atau
   - 3 putaran berturut-turut tanpa perbaikan. App lalu menjelaskan bahwa kontrol tipe ini sudah mentok dan menyarankan langkah lain (misalnya ganti material, ganti tipe, atau buka Pareto).
3. **Tidak mengganti tipe fasad**, motif, material, dan massa, sama seperti v1.
4. **Grafik proses** di panel pencarian (dialog atau sheet di samping):
   - garis nilai metrik per evaluasi (naik-turun), garis terbaik-sejauh-ini, dan garis target dengan area "pass" berwarna hijau;
   - label putaran dan status ("Round 3 of 10 · best 37.2 W/m² · target ≤ 35");
   - metrik lain ditampilkan kecil dengan panah naik/turun, supaya user melihat efek samping (misalnya cooling lolos tapi daylight turun).
5. **Opsi lain.** Setelah selesai:
   - "Apply" (default sudah diterapkan, dengan Undo);
   - "Try another option": pencarian baru dengan seed berbeda, menghasilkan desain lolos yang lain. Hingga 3 opsi disimpan dan bisa dibandingkan berdampingan (nilai metrik + thumbnail elevasi);
   - pilihan "Don't make other metrics worse": skor pencarian diberi penalti bila metrik lain yang sudah lolos menjadi gagal.
6. **Penjelasan singkat** di awal (sekali, bisa ditutup): "We keep your facade type and tune openings, shading and surface. Each dot is one tried design."

### Kriteria penerimaan

- Klik kartu gagal → proses berjalan di worker dengan grafik yang bergerak, bisa dibatalkan, dan Undo mengembalikan desain sebelumnya.
- `ftype`, `motif`, `mat`, dan massa tidak berubah setelah pencarian (dites).
- Satu putaran dengan seed yang sama menghasilkan angka yang sama dengan `optimizeMetric` v1 (dites terhadap golden).
- Tes e2e: preset yang gagal cooling → klik → berakhir dengan status pass atau pesan "mentok" yang jelas.

## 3. Hapus tab Cities

- Hapus item "Cities" dari navigasi header, halaman `features/cities/`, dan tautan Help yang mengarah ke sana. Navigasi menjadi 7 bagian.
- Fungsi `rankCities` dan golden test-nya tetap di `core/` (tidak dipakai UI, tapi tidak merugikan). Perhitungan peringkat kota otomatis di `state/engine.ts` dimatikan supaya tidak membuang waktu.
- Pilihan kota di panel Location tetap ada.
- Tes e2e "every section renders" diperbarui.

## 4. Visualisasi 3D angin dan panas

> Lanjutan (23 Des 2026): tampilan studio 3D penuh ala AeroBIM dan koordinasi sumber angin dengan bulan desain ada di `Spec Envelope Gen v4 (studio angin & panas 3D).md`.

### Referensi

AeroBIM (`aerobim.html`, video referensi 23 Des 2026) menampilkan:

- bidang kecepatan angin mendatar di ketinggian pejalan kaki (1,2 m) dengan peta warna dan partikel yang bergerak;
- potongan tegak (barat–timur, selatan–utara) dengan garis alir;
- perspektif 3D dengan kubah lintasan matahari dan peta panas permukaan tanah;
- solver pratinjau **lattice Boltzmann** (D2Q9 untuk 2D, D3Q19 untuk 3D) dengan turbulensi **Smagorinsky**. Resolusi 2D 128²–512², 3D 48²–100². Suhu udara dihitung dari adveksi panas permukaan yang terkena matahari (pendekatan sol-air);
- pilihan peta warna (Turbo, Jet, Viridis, Inferno, biru–merah), rentang otomatis atau min/maks, jumlah partikel, rata-rata waktu, simpan JPG/video.

AeroBIM juga memakai three r128, sama dengan app ini, jadi geometri dan shader bisa dipakai dengan sedikit penyesuaian.

### Perilaku yang diinginkan

Lapisan analisis "Wind" dan lapisan baru "Heat" di viewport 3D Design menampilkan:

| Tampilan | Isi |
| --- | --- |
| Denah angin | Bidang mendatar di tinggi potong (default 1,2 m), warna = kecepatan (m/s), partikel bergerak mengikuti aliran, legenda |
| Potongan | Bidang tegak yang bisa digeser, garis alir/partikel, arah barat–timur atau selatan–utara |
| Perspektif 3D | Bidang angin + bangunan + konteks OSM, atap bisa dibuat tembus pandang |
| Peta panas | Suhu permukaan tanah dan udara dekat tanah dari paparan matahari jam yang dipilih, bayangan bangunan dan konteks ikut dihitung |
| Sun path | Kubah lintasan matahari (opsional) di atas model |

Kontrol: solver 2D denah (cepat) atau 3D volume, resolusi (2D 128²/192²/256², 3D 48²/64²/80²), tinggi analisis, permukaan tanah (aspal, beton/paving, rumput), besaran (kecepatan/tekanan untuk Wind; suhu udara/UTCI untuk Heat), potongan tegak (3D), partikel, garis alir, palet ramah buta warna, jeda dan ulangi solver. Jam, tanggal, arah dan kecepatan angin mengikuti jam desain dan parameter angin yang sudah ada di panel Location, sehingga sama dengan model fisika lainnya.

### Arsitektur

- `core/cfd/lbm.ts`: solver D2Q9/D3Q19 + Smagorinsky, murni TypeScript pada `Float32Array`, tanpa DOM. Kode dari `aerobim.html` boleh disalin langsung bila cocok, lalu dipecah menjadi modul yang bisa dites.
- `core/cfd/domain.ts`: voxelisasi massa bangunan (`B`), komponen fasad v2, dan kotak konteks OSM ke grid solid; profil angin masuk (power law lapisan batas).
- `core/cfd/utci.ts`: UTCI (polinomial resmi Bröde dkk., dikonversi dari pythermalcomfort, lisensi MIT) dan kategori stres panas. MRT orang berdiri disederhanakan (radiasi langsung pada luas proyeksi, setengah difus dan pantulan tanah, gelombang panjang dari udara dan tanah).
- `core/cfd/heat.ts`: suhu permukaan sol-air per sel tanah dari radiasi matahari (`core/climate`), bayangan, dan albedo bahan tanah (aspal, beton/paving, rumput). Adveksi oleh medan angin untuk suhu udara dekat tanah.
- Worker: solver berjalan progresif di worker khusus `cfd.worker` (supaya job lain tetap jalan), mengirim snapshot medan (kecepatan/suhu) beberapa kali per detik sebagai `Float32Array` transferable. Tombol jeda/batal.
- `render/flow3d.ts`: bidang tekstur berwarna, jejak partikel yang diadveksi di CPU (mati bila sistem meminta reduced motion), garis alir, potongan tegak; legenda di DOM. Mengikuti penanganan context loss `Viewport3D` yang sudah ada.

### Hubungan dengan angka KPI

Angka dari solver **juga dipakai** untuk KPI (keputusan Dec 23, 2026):

- Sebelum solver selesai untuk desain saat ini, KPI angin dan panas memakai model cepat v1 (`windField`, `uhi`) dengan label "quick model".
- Setelah solver konvergen untuk desain dan kondisi yang sama, KPI memakai hasil solver dengan label "CFD preview": kecepatan angin pejalan kaki, beban angin dari tekanan di muka fasad, suhu udara dekat tanah, dan UTCI. Jika desain berubah, KPI kembali ke model cepat sampai solver selesai lagi.
- Golden test v1 tetap menguji model cepat. Hasil solver diuji dengan tes tersendiri.

### Peta warna

Dua versi, dipilih dengan checkbox "Colour-blind friendly palette" (disimpan di pengaturan user):

- **Bawaan:** mengikuti AeroBIM (Turbo untuk kecepatan, Inferno untuk suhu dan UTCI, biru–merah untuk tekanan).
- **Ramah buta warna:** Viridis untuk kecepatan, Cividis untuk suhu.

Legenda dan ekspor gambar mengikuti palet yang aktif.

### Indeks kenyamanan termal

Peta panas menampilkan suhu permukaan, suhu udara dekat tanah, dan **UTCI** (Universal Thermal Climate Index) per sel tanah, dihitung dari suhu udara, kelembapan, kecepatan angin dari solver, dan suhu radiasi rata-rata (radiasi matahari langsung/difus + bayangan). Kategori stres panas UTCI (tidak ada, sedang, kuat, sangat kuat, ekstrem) ditampilkan di legenda.

### Kriteria penerimaan

- Mode 2D 128² (bawaan) selesai < 10 detik di laptop menengah; 192²/256² dan 3D lebih lama. UI tetap responsif selama solver berjalan.
- Solver berhenti sendiri saat rata-rata kecepatan sudah tenang (perubahan < 0,4 % per 100 langkah setelah 1.500 langkah), atau paling lambat di 4.000 langkah. Pada kasus kedua wake masih melepas vortex, jadi KPI adalah rata-rata waktu dan ini disebutkan di UI.
- Mengubah massa atau arah angin memulai ulang solver otomatis (debounce).
- Tes unit solver: aliran kanal kosong mempertahankan kecepatan masuk; satu blok menghasilkan zona lambat di belakang dan percepatan di sudut (uji kualitatif dengan batas angka).
- Tes e2e: buka lapisan Wind → kanvas tampil, solver berjalan, jeda berfungsi, tidak ada error konsol.

## 5. Ground truth: rincian rumus dan nilai antara

### Tujuan

Performance dibagi menjadi dua subtab: **Performance** (isi sekarang) dan **Ground truth**. Ground truth membuka logika model fisika yang **sudah ada** (`calc()` dan `hourlyRun()`), supaya user bisa memeriksa dari mana setiap angka berasal. Tidak ada rumus baru dan angka tidak berubah.

### Isi subtab Ground truth

1. **Alur perhitungan.** Urutan tahap `calc()` sesuai kode: base (`calcBase`) → glazing → daylight grid → tipologi → 360° (bila aktif) → struktur → ekonomi → DGP → comfort → UHI → wind field. Untuk tiap tahap ditampilkan metrik yang diubah tahap itu (nilai sebelum → sesudah). Tahap yang tidak mengubah apa pun ditandai "no change".
2. **Rincian rumus per metrik.** Bagian yang bisa dibuka untuk OTTV, shading block, transmisi, SC/SHGC, beban pendinginan dan energi, daylight (DF, sDA), ASE, beban angin, capex, payback, NPV/IRR, EUI, dan embodied carbon. Tiap langkah menampilkan:
   - nama dan simbol (misalnya `block`, `tr`, `sc`);
   - rumus seperti di kode, misalnya `OTTV = 0,7·U_w·(1−WWR)·ΔT·(1−0,4·block) + U_f·WWR·ΔT_f + SC·WWR·SF`;
   - rumus dengan angka dimasukkan;
   - hasil dengan satuan, dan dari mana nilai input berasal (parameter user, tabel material/motif, iklim, atau langkah sebelumnya). Input bisa diklik untuk melompat ke langkahnya.
3. **Simulasi per jam** (bila `hourly` aktif). Ringkasan tahunan (jam terisi, energi, beban puncak, sDA, ASE) dan tabel per bulan. Ada juga penelusuran satu jam: pilih tanggal dan jam, lalu tampil posisi matahari, sinar langsung terhalang atau tidak, `beam`, `Ivert`, `Qs`, `Qcond`, `load`, `COP`, dan kontribusi jam itu ke sDA/ASE.
4. **Cek konsistensi.** Tiap langkah dihitung ulang dari nilai input yang ditampilkan, lalu dibandingkan dengan nilai model (✓ jika sama sampai pembulatan tampilan). Hasil akhir trace harus sama persis dengan angka di subtab Performance.
5. **Ekspor.** Unduh rincian sebagai CSV/JSON (langkah, rumus, input, hasil) untuk laporan atau pengecekan di spreadsheet.

### Arsitektur

- `core/trace.ts`: penjelas terpisah. Kode fisika yang dijaga golden **tidak disentuh**; penjelas menurunkan ulang setiap langkah `calcBase` dengan ekspresi dan urutan operasi yang sama, memutar ulang tahap-tahap `calc()` memakai fungsi aslinya, dan memutar ulang `hourlyRun` dengan total per bulan. Hasil akhirnya lalu dibandingkan dengan model asli (`Object.is`). Ini sekaligus pemeriksaan independen: bila rumus di penjelas dan di model berbeda, cek gagal.
- Subtab memakai pola ARIA tabs dengan `focusgroup="tablist nomemory"` (polyfill `@microsoft/focusgroup-polyfill` 1.6.0 untuk browser tanpa dukungan), seleksi mengikuti fokus, dan panel tak aktif `hidden="until-found"` dengan sinkronisasi `beforematch`.
- Trace dijalankan atas permintaan (saat subtab dibuka atau desain berubah), bukan di setiap perhitungan, supaya slider tetap cepat.
- Rumus ditulis sekali di tempat langkah dicatat (teks rumus + daftar input), lalu dirender dengan format angka yang sama dengan bagian lain.

### Kriteria penerimaan

- Golden test v1 tetap lolos sama persis, dengan perekam aktif maupun tidak (dites).
- Untuk semua 493 skenario golden, nilai akhir trace sama dengan `Metrics` (dites; lolos sama persis).
- Semua langkah lolos cek konsistensi untuk desain default dan 8 tipe fasad.
- Subtab bisa dibuka dengan keyboard dan dibaca screen reader (rumus sebagai teks, bukan gambar).

## Milestone pengerjaan

| Fase | Isi | Gerbang |
| --- | --- | --- |
| 1 | Hapus Cities · **selesai Dec 23** | Tes v1 + e2e lolos |
| 2 | Perbaiki metrik yang gagal: loop pencarian, grafik, opsi lain, kartu bisa diklik · **selesai Dec 23** | Kriteria penerimaan bagian 2 |
| 3 | Visualisasi angin dan panas: solver LBM di worker, domain, render, peta panas · **selesai Dec 23** | Kriteria penerimaan bagian 4 |
| 4 | Model fasad gabungan: data, render, fisika gabungan, editor komponen, library/ekspor · **selesai Dec 23** | Golden v1 tetap lolos; tes model gabungan |
| 5 | Pipeline gambar berbasis bentuk: struktur, elemen, pemetaan tipe, rekonstruksi, laporan · **selesai Dec 23** | Set uji foto memenuhi target |
| 6 | Subtab Ground truth: perekam trace, alur tahap, rincian rumus, per jam, cek konsistensi, ekspor · **selesai Dec 23** | Kriteria penerimaan bagian 5 |

Fase 1–2 kecil dan bisa langsung dikerjakan. Fase 4 harus selesai sebelum fase 5, karena precedent gabungan butuh model komponen. Fase 3 tidak bergantung pada fase 4–5.

## Keputusan

| Topik | Keputusan (Dec 23, 2026) |
| --- | --- |
| Angka solver angin | Dipakai juga untuk KPI setelah solver konvergen; model cepat v1 sebelum itu |
| Kode `aerobim.html` | Boleh disalin langsung bila cocok |
| Peta warna | Dua versi: bawaan AeroBIM dan ramah buta warna, dipilih dengan checkbox |
| Foto uji | Dicari dari sumber bebas lisensi |
| Fisika tipe gabungan | Fisika khusus tiap tipe ikut dihitung per luas komponen |
| Batas putaran pencarian metrik | Diatur user (1–30, default 10) |
| Peta panas | Termasuk UTCI dan kategori stres panas |
| Kedalaman elemen dari foto | Nilai bawaan per jenis elemen (sirip 60 cm, louver 30 cm, egg-crate 40 cm, dst.), ditandai "assumed depth", bisa diubah user |
| Tema terang/gelap | Membatalkan "dark only": dua tema, default ikut sistem. Terang = palet halaman onboarding, gelap = palet studio yang lama. Tombol matahari/bulan di header dan landing (dua keadaan: sistem ⇄ kebalikannya), disimpan di `envgen_color_scheme` |
| Laporan klien | Kartu "Client report" di Performance dan Export: PDF (jsPDF 4.2.1, font Inter OFL disematkan agar simbol rumus tampil) dan PNG (tata letak sama, 150 dpi). Isi: data desain, ringkasan verdict vs target (SNI 6389, LEED v4, ISO 7730), gambar elevasi dan 3D, grafik, semua metrik rinci, CFD bila sudah dijalankan, Ground truth (opsional), metode dan asumsi |

## Pertanyaan terbuka

Tidak ada pertanyaan terbuka saat ini.
