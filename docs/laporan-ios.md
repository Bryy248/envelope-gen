# Laporan progres app iOS Envelope Gen

Per 2 Jan 2027 (diperbarui sore). Sumber: spec [#013](specs/%23013%20-%20iOS%20v1.0%20-%20Aplikasi%20iOS%20Cek%20Fasad.md) dan
[#014](specs/%23014%20-%20iOS%20v1.0%20-%20Role%20dan%20onboarding.md) (keduanya In progress), kode di `ios/` dan
`envelope-gen/src/bridge/`.

## Ringkasan

App iOS v1.0 untuk iPhone dan iPad (iOS 18 ke atas, SwiftUI) sudah bisa dipakai dari awal sampai akhir untuk ketiga
mode Cek Fasad: **Quickstart**, **From a photo**, dan **Compare types**. Alurnya: pilih role → isi lokasi, dinding, tipe fasad, material, dan goal →
Auto-design → hasil 2D/3D dengan layer → simpan, ekspor PDF/OBJ.

Semua berjalan **tanpa server**. Perhitungan memakai mesin yang sama dengan web dan berjalan di perangkat. Data
tersimpan di perangkat, dengan sinkron iCloud yang sudah disiapkan tapi belum dinyalakan.

Yang belum: sinkron iCloud yang benar-benar aktif, dan persiapan rilis
(icon final, kebijakan privasi, audit aksesibilitas, TestFlight).

## Prinsip: serverless

- **Tidak ada backend milik tim.** Tidak ada server, database, atau API yang perlu dirawat.
- **Hitung di perangkat.** Mesin fisika dan ML web (`src/core`) dibundel menjadi satu file (±712 KB) dan dijalankan di
  WKWebView tersembunyi di HP. Hasilnya sama dengan web: 60 skenario golden cocok dengan toleransi 1e-9. Perhitungan
  tetap jalan tanpa internet.
- **Data milik user.** Desain disimpan di perangkat (SwiftData). Sinkron antar-perangkat direncanakan lewat iCloud
  user sendiri (CloudKit privat): dikelola Apple, gratis, tanpa login di app. Foto fasad tidak diunggah.
- **Privasi:** tidak ada data yang dikumpulkan developer (label App Store "Data Not Collected").

## Yang sudah ada

### Onboarding dan role (#014)
- Pilih role wajib di awal: Home owner, Design professional, Developer, Student or lecturer.
- Halaman izin Location dan Camera, masing-masing dengan alasan satu kalimat dan opsional. Bila ditolak, muncul baris
  Open Settings dan alurnya tetap jalan.
- Role menentukan mode yang tampil dan apa yang ditonjolkan di hasil:
  - Home owner: penghematan di atas;
  - Developer: jumlah unit;
  - Student or lecturer: rumus langsung terbuka.
- Role bisa diganti di Settings, dan onboarding bisa diulang.

### Quickstart
- Wizard 4 langkah dengan progress bar di bawah judul dan tombol utama di bawah layar:
  1. **Location:** cari 98 kota atau pakai lokasi sekarang, lengkap dengan peta kota.
  2. **Wall:** 8 arah atau kompas HP, Width (m), Height (m), lantai.
  3. **Facade:** 8 tipe dengan thumbnail dan material yang cocok, dengan harga/m².
  4. **Goal:** 5 goal dan nama proyek.
- Setiap langkah menampilkan preview 2D/3D yang ikut berubah.
- Auto-design memakai material yang dipilih user, dengan progress dan Cancel. Hasil tersimpan otomatis.

### Hasil
- Judul = nama proyek (bisa di-rename), lalu tipe · material · lokasi.
- Viewer **2D/3D** dengan layer **Elevation · Heat · Wind · Runoff**, legenda, dan fullscreen. Model 3D bisa diputar
  dan di-zoom, lengkap dengan kaca, lantai, massa bangunan, dan cahaya matahari.
- 7 metrik (OTTV, sDA, ASE, DGP, PPD, beban angin, payback) dengan goal dan status Pass/Fail. OTTV dicek terhadap
  SNI 6389.
- Penghematan Rp/tahun, kWh, dan payback terhadap kaca polos (tarif PLN Rp 1.444,7/kWh).
- **How we calculate:** rumus per langkah dan pemisahan dua klaim, yaitu bisa direproduksi (20/20 hasil, 32/32
  langkah cocok) dan belum divalidasi dengan pengukuran.
- **Balance all metrics:** sweet spot, memakai fitur web #012.
- **Export:**
  - PDF report A4 (5 halaman, ±820 KB): ringkasan, layer, ground truth;
  - model 3D OBJ;
  - ringkasan teks.

  Semua lewat share sheet iOS.

### Lainnya
- **Saved dan Recent:** nama proyek paling besar, cari, geser untuk hapus (juga di Recent).
- **iPad:** sidebar (Check, Saved, Settings) dan hasil dua kolom. Layout mengikuti ukuran jendela (Split View, Stage
  Manager).
- **Tampilan:**
  - latar gradasi blur Solar & Tangerine (terang dan gelap) dengan kartu kaca buram dan hero "Check a facade";
  - tombol utama solar dengan teks hitam; progress solar → tangerine;
  - tab terpilih tangerine (#C2561A di mode terang, #FB9649 di mode gelap);
  - komponen tetap bawaan iOS (Liquid Glass otomatis di iOS 26 ke atas);
  - UI berbahasa Inggris.

## Kualitas

| Bagian | Hasil terakhir |
| --- | --- |
| Tes iOS (Swift Testing) | 13 lolos: paritas 60 skenario golden, mesin, katalog, Quickstart, ekspor PDF/OBJ, model 3D |
| Tes UI iOS | 3 alur lolos di iPhone 17 Pro dan iPad Pro 13" (onboarding, Quickstart penuh + 3D + ekspor, ganti role) |
| Kecepatan (simulator) | Auto-design ±0,4 s, sweet spot ±2,4 s, ganti layer ±90 ms per gambar |
| Web (dipakai bersama) | Vitest 335, Playwright Chrome 49/49 dengan golden bit-exact |

Catatan: tes UI masih memakai XCTest karena Xcode 27.2 belum mengizinkan Swift Testing di target tes UI. Tes lainnya
sudah Swift Testing. Semua angka kecepatan dari simulator; belum diukur di iPhone fisik.

## Yang belum dikerjakan (v1)

| # | Pekerjaan | Keterangan |
| --- | --- | --- |
| 1 | ~~From a photo~~ | Selesai 2 Jan 2027 (bridge op `precedent`, foto tidak disimpan). |
| 2 | ~~Compare types~~ | Selesai 2 Jan 2027. |
| 3 | **Sinkron iCloud aktif** | Entitlement iCloud + container `iCloud.com.brian.envelopegen`, skema produksi di CloudKit Console, tes dua perangkat. Role juga ikut tersinkron. |
| 4 | **Persiapan rilis** | Icon final, URL kebijakan privasi (domain Vercel dari user), `PrivacyInfo.xcprivacy`, audit Accessibility Inspector dan Dynamic Type terbesar, signing + TestFlight. |
| 5 | **Ukur di iPhone fisik** | Target spec: Auto-design ≤ 10 s, hasil pertama ≤ 60 s sejak app dibuka. |
| 6 | **Tes tambahan** | Tes unit role dan izin dengan tiruan, tes UI izin ditolak; pindahkan tes UI ke Swift Testing saat Xcode 27.3. |
| 7 | **Dokumen** | Tandai #013/#014 Done setelah 1–4, lalu merge change ke tech/flow/design. |

Keputusan yang masih terbuka: Auto-design iOS bisa memberi desain berbeda dari web untuk seed yang sama (`BUGS.md`
#1, diterima untuk v1). Memperbaikinya mengubah golden ML web, jadi perlu spec tersendiri bila diinginkan.

## Rencana v2 dan batas serverless

Fitur v2 dari dokumen Superapp melibatkan **lebih dari satu orang**: Partner Review (insinyur), RFQ ke vendor, chat,
Katalog bersama, role Facade partner, dan Advisor AI. Data yang dibagi antar-user butuh tempat penyimpanan bersama, dan
ini tidak bisa dipenuhi hanya dari penyimpanan di perangkat.

| Pilihan | Tetap "tanpa server sendiri"? | Catatan |
| --- | --- | --- |
| CloudKit database publik/berbagi | Ya (dikelola Apple) | Semua pihak harus punya Apple ID; vendor dan insinyur di Windows/Android sulit ikut; tidak bisa menjalankan logika server (notifikasi RFQ, AI). |
| Supabase (rencana awal, region Singapura) | Ya, tidak ada server yang dirawat tim, tapi layanan berbayar pihak ketiga | Satu database untuk iOS dan web, Sign in with Apple, realtime chat, penyimpanan gambar kerja. |
| Advisor AI | Butuh minimal satu fungsi serverless | Kunci API model AI tidak boleh ada di app; perlu Supabase Edge Function atau fungsi Vercel. |
| In-App Purchase (Pro) | Ya | Dikelola App Store; tidak butuh server untuk langganan sederhana. |

Perlu keputusan sebelum v2: apakah "serverless" berarti **tanpa server yang dirawat sendiri** (Supabase dan fungsi
serverless boleh), atau **tanpa layanan cloud sama sekali**. Pada arti yang kedua, fitur v2 yang melibatkan insinyur
dan vendor tidak bisa dibuat.

## Urutan kerja yang disarankan

1. ~~From a photo~~ selesai 2 Jan 2027.
2. ~~Fitur per role (#016, iOS v1.0)~~ selesai 2 Jan 2027; tinggal keputusan basis payback (#016 pertanyaan 6).
3. Sinkron iCloud dan tes dua perangkat.
4. Persiapan rilis dan TestFlight internal, lalu uji singkat dengan 3–5 user (riset yang ditunda di #013).
5. Keputusan batas serverless untuk v2, lalu spec v2.
