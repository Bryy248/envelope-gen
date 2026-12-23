# Spec Envelope Gen v4: studio angin dan panas 3D

Tanggal: 23 Des 2026. Status: **disetujui 23 Des 2026**, dikerjakan per fase.

## Kenapa spec baru (bukan v2 atau v3)

- **v2 §4** (visualisasi 3D angin dan panas) sudah selesai dan sudah dites. Isinya solver LBM, bidang warna, partikel, garis alir, dan potongan. Yang diminta sekarang bukan solver baru, tapi **cara menampilkan** yang meniru AeroBIM, plus koordinasi sumber angin. Kalau ditempel ke v2, spec yang sudah ditutup terbuka lagi dan riwayat keputusannya tercampur.
- **v3** temanya fasad eksisting dan deliverable klien, dan kedelapan fasenya sudah selesai.
- Jadi v4 berdiri sendiri dan merujuk ke v2 §4 sebagai fondasi. Spec v2 cukup diberi catatan tautan ke v4.

## Referensi

- Video `WhatsApp Video 2026-12-23 at 13.41.29.mp4` (25 detik, AeroBIM, Jakarta 23 Des pukul 13.00).
- `aerobim.html` (fungsi `draw3D`, `updateStreams`, `spawn3`, `fitCamera`, `drawSunView3D`, `sunAnalysis`, `dominantWind`, `cityWeather`, `applyWind`).

### Isi video

| Detik | Tampilan | Yang terlihat |
| --- | --- | --- |
| 0–10 | Perspektif 3D, orbit | Bidang kecepatan angin 1,2 m menutupi seluruh tapak (palet Turbo 0–3,4 m/s), bangunan di tengah, partikel bergerak, garis arus. Huruf kompas U, T, S, B di tanah, cincin dan busur lintasan matahari di atas. Judul kiri atas: "Kecepatan angin, bidang 1,2 m · Jakarta, 23 Des pukul 13.00. Angin 4,1 m/s dari 295°, suhu udara 32,2 °C". HUD kiri bawah: iterasi, langkah/detik, perubahan, "Aliran sudah mantap". |
| 10–14 | Sun path | Kiri: diagram stereografik dengan jalur matahari per bulan dan jam. Kanan: 3D peta lama penyinaran langsung di tapak, kubah, dan tabel info matahari (azimut/tinggi, terbit/terbenam, radiasi, langit terlihat). |
| 14–20 | Perspektif 3D, sudut rendah | **Garis arus 3D** melengkung naik melewati atap dan turun di belakang bangunan; zona lambat (biru) di belakang. |
| 16–18 | Potongan barat–timur | Bidang tegak berwarna dengan garis alir, aliran naik di atas atap, resirkulasi di belakang. Tooltip nilai di kursor ("4,02 m/s"). |
| 18 | Denah 2D | Bidang mendatar dengan denah ruang bangunan, tooltip nilai, skala meter, panah utara. |
| 20–25 | Perspektif 3D, mata pejalan kaki | Kamera rendah di tepi tapak, bidang warna dan partikel membentang ke horizon. |

Baris bawah selalu ada: tombol **Putar hari**, slider **tanggal** (23 Des), slider **jam** (13.00), dan info "Matahari 66,1° di atas horizon, azimut 222°". Bilah atas: pilihan besaran (kecepatan angin dan lainnya), centang Partikel, Panah, dan Garis arus 3D.

## Kondisi aplikasi sekarang (tangkapan layar 23 Des)

- Lapisan Wind/Heat tampil di viewport 3D **kecil** (separuh lebar, di samping elevasi 2D). Kamera dekat ke fasad, jadi tapak dan aliran di sekitarnya hampir tidak terlihat.
- Panel 2D di sampingnya tetap elevasi fasad (Cp), bukan denah aliran.
- Tidak ada pilihan tampilan Denah / Potongan / Perspektif / Sun path, tidak ada kompas, kubah matahari, judul kondisi, HUD solver, slider tanggal dan jam, maupun tooltip nilai.
- Garis arus hanya di bidang 1,2 m. Di mode 3D volume belum ada garis arus yang naik melewati atap.
- **Sumber angin tidak sinkron dengan waktu desain:** `wauto` memakai rumus lintang setahun (`autoWind(lat)`) atau rata-rata EPW setahun (`wdp`, `wsm`). Contohnya Jakarta: aplikasi 120° pada 3 m/s, sedangkan AeroBIM untuk Desember 295°.

## 1. Studio 3D angin dan panas

### Perilaku

Saat lapisan **Wind** atau **Heat** dipilih di 3D, tombol **"Open wind & heat studio"** membuka tampilan penuh lebar halaman Design. Panel kontrol kiri tetap ada, sedangkan elevasi 2D disembunyikan selama studio terbuka. Studio berisi:

| Tab | Isi |
| --- | --- |
| **3D perspective** (bawaan) | Seluruh domain tapak. Kamera awal mengikuti `fitCamera` AeroBIM (serong atas, seluruh tapak terlihat), orbit/zoom/pan, dan preset kamera: Overview, Eye-level, Top, Facade. Bidang warna di tinggi analisis, bangunan (massing + fasad + komponen) dan konteks OSM, partikel, garis arus, dan opsional panah. |
| **Plan** | Bidang mendatar 2D penuh dengan garis bangunan, skala meter, panah utara, dan tooltip nilai di kursor. |
| **Section** | Potongan tegak barat–timur atau utara–selatan yang bisa digeser, dengan garis alir dan tooltip. Butuh mode 3D volume; di mode 2D ada ajakan untuk beralih. |
| **Sun path** | Diagram stereografik (bisa juga ekuidistan) dan 3D lama penyinaran langsung atau faktor langit di tapak, dengan kubah dan tabel info matahari. |

Elemen tetap di studio:

- **Judul kondisi** kiri atas, misalnya "Wind speed, 1.2 m plane · Jakarta, 23 Dec 13:00 · wind 4.1 m/s from 295° · air 32.2 °C".
- **HUD solver** kiri bawah: iterasi, langkah/detik, perubahan (residual), dan status "Settling…" atau "Flow settled".
- **Kompas** N/E/S/W di tanah dan **busur lintasan matahari** di atas (opsional), dengan matahari jam desain sebagai bola.
- **Baris waktu** di bawah: slider tanggal dan jam yang terhubung ke bulan dan jam desain, plus tombol **Play day** (matahari berjalan 05.00–19.00, solver panas diperbarui, angin tetap).
- **Legenda** kanan atas dengan satuan, mengikuti palet aktif (bawaan atau ramah buta warna, v2).
- **Pilihan besaran**: wind speed, pressure, air temperature, UTCI. Centang Particles, Arrows, 3D streamlines.
- Tombol **Save image (JPG/PNG)** dan, opsional, **Record video (WebM)** 6/12/24 detik seperti AeroBIM.

### Garis arus 3D

- Di mode **3D volume**, garis arus di-seed di sisi hulu pada beberapa ketinggian (0,5 m sampai sekitar 1,35 × tinggi bangunan) dan diintegrasi di medan 3D (`sampleVel` trilinier, RK2). Hasilnya terlihat naik melewati atap dan turun di wake, seperti di video.
- Di mode 2D, garis arus tetap di bidang analisis, seperti sekarang.
- Partikel 3D di-spawn di volume (`spawn3`), dengan ekor jejak dan umur acak. Tidak bergerak bila sistem meminta reduced motion.

### Arsitektur

- `render/studio3d.ts` adalah scene three r128 baru yang memakai ulang `FlowLayer` (`render/flow3d.ts`) dan geometri bangunan dari `Viewport3D`.
- `features/design/WindStudio.tsx` berisi tab (pola ARIA tabs yang sudah ada), baris waktu, HUD, dan tooltip.
- Worker CFD tetap satu. Snapshot 3D yang dikirim ditambah medan 3D yang dikompres (Float16 atau stride) untuk integrasi garis arus di main thread, atau garis arus dihitung di worker lalu dikirim sebagai polyline. Pilihan diputuskan saat implementasi berdasarkan ukuran data.
- Sun path: `core/climate/sun.ts` (sudah ada) ditambah `core/climate/sunHours.ts` (ray-cast per sel tapak terhadap massa dan konteks, dicache per tanggal dan lokasi).

## 2. Koordinasi sumber angin ("Auto from location")

### Masalah

Ada tiga sumber angin yang tidak saling tahu: slider Wind (arah dan kecepatan), `wauto` (rata-rata setahun), dan waktu desain (bulan dan jam) yang dipakai matahari dan solver panas. Akibatnya studio bisa menampilkan matahari Desember dengan angin musim kemarau.

### Perilaku yang diinginkan

Grup **Wind** mendapat pilihan **"Wind source"**:

| Pilihan | Arah dan kecepatan | Catatan di UI |
| --- | --- | --- |
| **Year-round (default sekarang)** | Seperti sekarang: EPW rata-rata setahun, atau rumus lintang | "Prevailing wind over the year" |
| **Design month** | EPW: arah paling sering (mawar 16 arah) dan rata-rata kecepatan pada bulan desain. Tanpa EPW: pola muson per bulan untuk wilayah (Indonesia selatan, utara, dan ekuator seperti `cityWeather`), ditandai sebagai perkiraan | "From the EPW, December: from 290° (34 % of hours), 3.8 m/s" atau "Typical monsoon for December (estimate, not station data)" |
| **Design hour (EPW only)** | Arah dan kecepatan jam desain dari EPW | "EPW, 23 Dec 13:00" |
| **Manual** | Slider bebas (menggeser slider = manual) | "Manual" |

- Tombol "Auto from location" menjadi pilihan sumber di atas. Catatan di bawahnya selalu menyebut sumber, bulan, dan apakah itu data atau perkiraan.
- **Studio dan CFD selalu memakai angin yang sama dengan panel Wind**, karena keduanya membaca `S.wd`/`S.ws` setelah sumber diterapkan. Judul studio menyebut sumbernya. Mengganti bulan/jam di baris waktu studio memperbarui angin bila sumbernya Design month/hour, dan solver mulai ulang (debounce, seperti sekarang).
- **Mawar angin** kecil (16 arah, per bulan) di grup Wind bila EPW dimuat, seperti `epwRose` AeroBIM.
- Golden test tetap aman: "Year-round" tetap bawaan dan rumusnya tidak berubah. Pilihan lain hanya aktif bila dipilih (`S.wsrc`, tidak ada = year-round).

## 3. Di luar cakupan (kecuali diputuskan lain)

- **Bangunan berongga** ("Berongga, ada bukaan" di AeroBIM: angin masuk ke ruang lewat jendela dan pintu). Model kita adalah fasad + massa pejal tanpa denah ruang. Ini bisa menyusul setelah impor IFC v3 membaca dinding dalam.
- Impor hasil OpenFOAM dan data BMKG.

## Fase pengerjaan

| Fase | Isi | Gerbang |
| --- | --- | --- |
| 1 | Sumber angin (§2): `wsrc`, muson per bulan, EPW per bulan/jam, mawar angin, catatan sumber · **selesai Dec 23** | Golden tetap lolos; tes unit per sumber |
| 2 | Studio 3D (§1): tampilan penuh, kamera fit + preset, kompas, judul, HUD, legenda, baris waktu + Play day · **selesai Dec 23** | e2e: buka studio, solver jalan, ganti jam |
| 3 | Garis arus dan partikel 3D di volume, panah, tab Plan dan Section dengan tooltip · **selesai Dec 23** (garis arus 3D dihitung di worker `CfdSim.streams3d()`; partikel 3D di volume menyusul di hari yang sama: worker mengirim medan 3D 8-bit `CfdSim.volume()` bersama garis arus, dan partikel di-spawn sampai sekitar 1,35 × tinggi bangunan) | Tes unit integrasi garis arus; e2e tab |
| 4 | Sun path (diagram stereografik + lama penyinaran 3D) dan simpan gambar/video · **selesai Dec 23** (simpan gambar PNG dengan judul kondisi; rekam video WebM belum dibuat, opsional) | Tes unit lama penyinaran (kotak di ekuator) |

## Keputusan (23 Des 2026, disetujui user)

1. Sumber angin bawaan: desain lama tetap **Year-round**; proyek baru dari onboarding memakai **Design month**.
2. Studio berupa tampilan penuh **di dalam Design**.
3. Simpan gambar wajib; rekam video WebM opsional di fase 4.
4. Bangunan berongga **di luar cakupan** v4.

## Pertanyaan terbuka (sudah dijawab, lihat Keputusan)

1. **Sumber angin bawaan:** tetap "Year-round" (aman untuk golden dan hasil lama), atau langsung "Design month" supaya cocok dengan video? Rekomendasi: bawaan tetap Year-round untuk desain lama, dan **Design month untuk proyek baru** dari onboarding.
2. **Letak studio:** tampilan penuh di dalam Design (rekomendasi), atau tab utama baru "Wind & heat"?
3. **Rekam video (WebM):** perlu di fase 4, atau cukup simpan gambar?
4. **Bangunan berongga:** benar di luar cakupan v4?

## Catatan implementasi (Dec 23, 2026)

- Sumber angin: `src/core/climate/windSource.ts` (`pickWind`, `monsoonWind`, `windRose`), `S.wsrc`, `S.doy`. Proyek baru lewat onboarding memakai `month`.
- Studio: `Viewport3D.setStudio()` (latar gelap, kamera Overview/Eye-level/Top/Facade, kompas, lintasan matahari hari desain + solstis, bola matahari), `features/design/WindStudio.tsx` (judul, HUD, baris waktu + Play day, diagram matahari, simpan gambar), `FlowSliceView.tsx` (Plan/Section dengan tooltip). Saat studio terbuka, kolom hasil pindah ke bawah viewport.
- Garis arus 3D: `CfdSim.streams3d()` di worker, dikirim kira-kira tiap 1 detik. Panah: `FlowLayer.buildArrows()`.
- Lama penyinaran: `src/core/climate/sunHours.ts` (ray-cast tiap 15 menit terhadap kotak bangunan dan konteks).
- Tes: `tests/unit/windSource.test.ts`, `sunHours.test.ts`, `cfd.test.ts` (garis arus 3D), dan e2e studio (buka/tutup, Plan/Section, Sun path, simpan gambar).

