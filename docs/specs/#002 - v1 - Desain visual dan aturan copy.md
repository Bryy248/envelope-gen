# #002 · v1 · Desain visual dan aturan copy

> **Nomor:** #002 · **Versi:** v1 · **Status:** Merged (23 Des 2026)  
> **Nama lama:** `Spec desain Envelope Gen (design.md) (export).md` (label versi di dalam teks, mis. "v2" atau "v5", adalah label lama; lihat [registry](README.md)).  
> **Dokumen hidup yang memuat hasilnya:** design.md (semua bagian).

Dec 22, 2026 · @Brian Chang

## Ringkasan

Envelope Gen versi React memakai **warna dari HTML lama** (tema gelap) dengan **gaya dashboard referensi**: latar rata, kartu padat bersudut besar, tab berbentuk pil, dan angka KPI besar. Spec ini melengkapi spec porting dan hanya mengatur tampilan serta teks antarmuka.

Prinsip:

1. **Warna tidak berubah.** Semua warna diambil dari variabel CSS di HTML; tidak ada warna baru kecuali yang dicatat di Pertanyaan terbuka.
2. **Gaya diganti.** Efek kaca transparan, gradien latar, blob warna, dan bayangan dihapus; diganti permukaan padat seperti referensi.
3. **Angka di depan.** Hasil fisika (OTTV, hemat energi, sDA, biaya) tampil sebagai angka besar; penjelasan di bawahnya kecil.
4. **Mode gelap sebagai utama.** HTML punya tema terang dan gelap; referensi hanya gelap. Mode terang menunggu keputusan.
5. **Teks mengikuti skill no-ai-slop**: tanpa emoji di judul, tanpa em dash di copy pendek, dan setiap kalimat memuat fakta khusus Envelope Gen.

## Token warna

Semua nilai diambil dari HTML lama (tema gelap, `:root:not([data-theme=light])`). Dua token permukaan dihitung ulang karena HTML memakai warna transparan di atas gradien, sedangkan gaya referensi butuh warna padat.

| Token baru | Nilai | Asal di HTML | Dipakai untuk |
| --- | --- | --- | --- |
| `--bg-page` | `#0f1a2e` | warna awal `--page` | Latar halaman, rata tanpa gradien |
| `--bg-card` | `#172238` | `--sf` (rgba 28,38,62 / 0,65) diratakan di atas `#0f1a2e` | Kartu |
| `--bg-raised` | `#2b3550` | `--wall` | Input, sel tabel yang disorot, tab tidak aktif |
| `--line` | `rgba(160,185,240,.18)` | `--ln` | Garis tipis, pembatas, grid grafik |
| `--text` | `#e8eefc` | `--ink` | Teks utama, angka KPI |
| `--text-muted` | `#9aa9c7` | `--mut` | Label, keterangan, sumbu |
| `--blue` | `#7fa8ff` | `--ac2` | Aksen utama: tab aktif, tombol utama, seri data 1 |
| `--green` | `#6fd6a8` | `--good` | Status baik, lolos SNI, chip penghematan, seri data 2 |
| `--amber` | `#f2c14e` | `--ac` | Peringatan dan satu sorotan per layar |
| `--red` | `#e0452f` | dipakai di HTML (juga `#d9503a`, `#d23b2f`) | Gagal, melebihi batas SNI |
| `--heat` | `hsl((1−v)×230, 75%, 52%)` | fungsi `heat` | Skala heat map overlay (biru → merah) |

Catatan:

- Biru dan hijau HTML mirip biru pastel dan mint di referensi, jadi pasangan ini menggantikan warna referensi tanpa menambah warna baru.
- Amber tidak ada padanannya di referensi. Pakai hemat: maksimal satu elemen amber per layar, selain peringatan.
- Halaman landing di HTML memakai palet terang tersendiri (`#fcfcfb`, `#14181c`, `#2438d6`). Landing ikut palet gelap di atas atau tetap terpisah, lihat Pertanyaan terbuka.
- Nilai tema terang tetap tercatat di HTML (`--ink #1f2a3d`, `--ac2 #5b8def`, `--good #2e9d7a`, `--ac #e8a93a`) bila mode terang dipertahankan.

## Tipografi

Font tetap dari HTML: **Instrument Sans** untuk judul dan angka besar, **Inter** untuk teks UI dan tabel. Gaya referensi diterapkan lewat ukuran dan ketebalan: angka KPI besar dan tipis, judul kartu sedang, label kecil dan redup.

| Peran | Font | Ukuran / tinggi baris | Tebal | Warna | Contoh |
| --- | --- | --- | --- | --- | --- |
| Angka KPI | Instrument Sans | 48 / 52 px | 400 | `--text` | 28,4 |
| Satuan di samping angka | Instrument Sans | 20 / 24 px | 400 | `--text-muted` | W/m² |
| Judul halaman | Instrument Sans | 28 / 32 px | 500 | `--text` | Performance |
| Judul kartu | Instrument Sans | 20 / 26 px | 500 | `--text` | OTTV |
| Teks UI | Inter | 14 / 20 px | 400 | `--text` | Lebar fasad |
| Label, sumbu, keterangan | Inter | 12 / 16 px | 400 | `--text-muted` | vs baseline kaca polos |
| Chip dan badge | Inter | 12 / 16 px | 500 | sesuai status | −48% |
| Tab pil | Inter | 14 / 20 px | 500 | `--text` | Insights |

Aturan:

- Semua angka di KPI, tabel, dan sumbu memakai `font-variant-numeric: tabular-nums` supaya tidak bergeser saat nilainya berubah.
- Letter-spacing −0,02em untuk angka KPI dan judul; 0 untuk teks lain.
- Format angka mengikuti bahasa antarmuka (koma desimal untuk Indonesia, titik untuk Inggris); lihat Pertanyaan terbuka.
- Huruf kapital semua (all caps) tidak dipakai, kecuali singkatan seperti OTTV dan SNI.

## Bentuk, spasi, dan elevasi

Sudut dibesarkan dan bayangan dihapus agar tampil seperti referensi; kedalaman dibedakan lewat warna permukaan, bukan bayangan.

| Token | Nilai | Sebelumnya di HTML | Dipakai untuk |
| --- | --- | --- | --- |
| `--radius-card` | 24 px | `--r` 14 px | Kartu |
| `--radius-inner` | 16 px | 10–12 px | Gambar, thumbnail, sel heat map di dalam kartu |
| `--radius-pill` | 999 px | 999 px | Tab, tombol, chip, input pencarian |
| `--radius-small` | 8 px | 4–8 px | Tooltip, sel tabel |
| `--space-1` … `--space-8` | 4, 8, 12, 16, 20, 24, 32, 48 px | campuran | Semua jarak, kelipatan 4 |
| `--gap-grid` | 16 px | campuran | Jarak antarkartu |
| `--pad-card` | 24 px | 12–16 px | Padding dalam kartu |
| Bayangan | tidak ada | 6 nilai `box-shadow` | Dihapus |
| Blur / kaca | tidak ada | `backdrop-filter`, latar transparan | Dihapus |

Tingkat permukaan, dari belakang ke depan:

1. `--bg-page`: latar halaman.
2. `--bg-card`: kartu.
3. `--bg-raised`: elemen di dalam kartu (input, baris tabel yang disorot, tab tidak aktif).
4. Putih `--text` dengan teks gelap: hanya untuk tab aktif dan tooltip, seperti tab “Overview” dan tooltip “56 orders” di referensi.

## Komponen

Setiap komponen di bawah mengganti elemen yang sudah ada di HTML; tidak ada komponen untuk fitur baru.

| Komponen | Tampilan | Menggantikan di HTML |
| --- | --- | --- |
| **Header** | Logo kiri, tab pil di tengah, tombol bantuan, mode Simple/Advanced, dan tema di kanan | Header + navigasi lompat (`nav.jump`) |
| **Tab pil** | Tinggi 36 px, padding 0 16 px. Aktif: latar `--text`, teks `--bg-page`. Tidak aktif: latar `--bg-raised`, teks `--text` | Tautan lompat, tombol 2D/3D, mode overlay |
| **Kartu** | `--bg-card`, radius 24, padding 24. Judul kartu di kiri atas; aksi (dropdown, “Lihat semua”) di kanan atas | `section.card`, `details.acc` |
| **Kartu KPI** | Judul, chip perubahan di kanan atas, angka 48 px + satuan, keterangan 12 px di bawah | Baris `kpi`, `glance` |
| **Chip perubahan** | Pil, latar warna status 20% transparan, teks warna status. Hijau = lebih baik dari baseline, merah = lebih buruk | Teks delta (`_delta`) |
| **Lampu status** | Titik 8 px + label (Lolos, Perlu dicek, Gagal) dengan hijau, amber, merah | Lampu lalu lintas di `glance` |
| **Dropdown** | Teks + panah kecil di pojok kartu, seperti “Month ▾” di referensi | `select` untuk orientasi, bulan, kota |
| **Slider** | Track 4 px `--bg-raised`, isi `--blue`, thumb 16 px putih; nilai angka di kanan label | `input[type=range]` |
| **Grup kontrol** | Accordion tanpa emoji; judul 14/500 + ikon panah. Pada mode Simple, grup ahli tersembunyi | `details.acc` |
| **Tombol utama** | Pil, latar `--blue`, teks `--bg-page`, tinggi 40 px | `.pri` |
| **Tombol sekunder** | Pil, latar `--bg-raised`, teks `--text` | `button` biasa |
| **Tabel** | Header 12 px `--text-muted`, baris 56 px, baris disorot memakai `--bg-raised` dengan radius 16, tanpa garis vertikal | Tabel performa, savings, library |
| **Tooltip** | Latar putih, teks gelap, radius 8, ekor kecil | Tooltip bawaan browser (`title`) |
| **Ikon** | Satu set ikon garis (mis. Lucide), 20 px, stroke 1,5 | Emoji di judul dan tombol |
| **Toast** | Pil di bawah tengah, latar `--bg-raised` | `showToast` |
| **Dialog** | Kartu di tengah dengan latar halaman digelapkan | `dialog` gambar outline, dialog DXF |

## Grafik dan overlay

Grafik mengikuti gaya referensi: garis tipis tanpa titik, area di bawah garis diisi tipis, grid hampir tak terlihat, dan tooltip putih saat disorot.

| Grafik di HTML | Gaya baru |
| --- | --- |
| Sparkline dan tren (`sparkline`) | Garis 2 px `--green`, isi area 12% transparan, tanpa sumbu |
| Cities: lokasi vs pengurangan energi | Batang horizontal `--blue`, kota yang dipilih `--amber`, label nilai di ujung batang |
| Pareto (`drawPar`) | Titik 6 px `--text-muted`; titik di front `--blue`; titik terpilih putih dengan cincin `--blue` |
| PCA, k-means, GMM | Titik 6 px, cluster memakai urutan `--blue`, `--green`, `--amber`, `--text-muted` |
| Sensitivitas OLS | Batang horizontal diurutkan dari pengaruh terbesar; positif `--red` (menaikkan OTTV), negatif `--green` |
| Sun path per jam | Grid sel jam × bulan seperti “Order statistics” di referensi: sel radius 8, warna dari `--bg-raised` sampai `--amber` sesuai radiasi |
| Penampang daylight | Garis `--blue`, area terang diisi tipis, batas kedalaman ruang garis putus `--text-muted` |
| Donut (bila ada komposisi, mis. material) | Cincin tebal 32 px dengan celah 4 px, legenda titik di kanan seperti “Top selling products” |

Overlay di viewport (Heat, Wind, Runoff, Daylight, Glare, Sky view, Sun hours, Surface temp, Wind load, Carbon, Worst issue):

- Skala warna tetap dari fungsi `heat` di HTML supaya pembacaan sama.
- Legenda skala berupa pil horizontal kecil di pojok kiri bawah viewport, dengan nilai minimum dan maksimum.
- Pilihan overlay memakai tab pil yang bisa digulir ke samping; 2D/3D berupa tab pil terpisah di kiri.
- Latar viewport `--bg-card`; garis grid gambar memakai `--line`.

## Aturan copy

Semua teks antarmuka mengikuti skill no-ai-slop. Skill itu mengatur tulisan, bukan warna atau layout, jadi aturan di bawah hanya berlaku untuk teks di UI dan dokumentasi.

### Aturan

1. **Tanpa emoji di judul, tab, atau tombol.** Pakai ikon garis dari satu set ikon, atau tanpa ikon.
2. **Tanpa em dash di copy pendek** (label, tombol, tooltip, keterangan satu kalimat). Pakai titik, koma, atau titik dua.
3. **Lolos tes portabilitas.** Kalimat yang bisa dipindah utuh ke produk lain diganti fakta khusus Envelope Gen: angka, satuan, standar, nama fitur.
4. **Angka mengalahkan kata sifat.** “OTTV turun 48%” lebih baik dari “performa jauh lebih baik”.
5. **Kata kosong dibuang**: just, simply, actually, truly, dan sejenisnya.
6. **Kata terlarang tidak dipakai**: delve, leverage, empower, streamline, robust, cutting-edge, elevate, supercharge, harness, dan daftar lengkap di skill.
7. **Kalimat aktif dengan kata kerja langsung.** “Aplikasi mencoba 200 varian”, bukan “200 varian dicoba oleh aplikasi”.
8. **Tanpa kalimat promosi.** Kartu seperti “Sellsy Pro” di referensi tidak dipakai; slotnya diisi hasil, mis. ringkasan studi kasus.
9. **Teks insight otomatis** (`buildInsights`) diaudit dengan mode detect skill ini sebelum rilis, karena isinya disusun dari template.

### Teks HTML yang diganti

| Teks di HTML | Masalah | Pengganti |
| --- | --- | --- |
| 📍 Location & climate, 📐 Base model, 🎨 Material, ☀ Room & daylight, 💨 Wind, 🏢 Context blocks, 🔬 Detailed performance model, ➕ Add-ons, ✎ Panel transforms, ✦ Motif library, 🖼 Image input, 🎲 Variation & optimize, 📐 Dimensions & floors, ▦ Module grid, ❓ How to use | Emoji di judul | Teks yang sama tanpa emoji, ikon garis opsional |
| 🪟 Double skin, ☀️ Solar BIPV, 🔺 Origami, 🌿 Green wall, 🔲 Egg-crate, 🫧 ETFE cushions | Emoji di pilihan tipologi | Nama tipologi + thumbnail render kecil |
| 🎲 Shuffle seed, 🎲 Shuffle massing, ⚡ Optimize for performance, ▶ Play day animation, ▶ Generate model from image, ⚙ Fit kinetic parameters | Emoji di tombol | Teks tombol tanpa emoji |
| Quick start — try a preset, or tweak the sections below | Em dash | Quick start. Pick a preset or change the settings below. |
| Every path leads to the same studio — build, analyse, tune, export. | Em dash, kalimat bisa dipindah ke produk lain | All six start options open the same studio. |
| A quick animated walkthrough … — no sound needed, just watch it cycle. | Em dash, “just” | A 60-second walkthrough of the four steps. No sound. |
| Not built yet — pick a preset below to start. | Em dash | No facade yet. Pick a preset below. |
| Next: choose a facade type and a goal, then press Auto-design — or set the sliders by hand. | Em dash | Next: choose a facade type and a goal, then press Auto-design. You can also set the sliders by hand. |
| Simple mode — only the essentials are shown. | Em dash | Simple mode hides expert panels. |
| Payback is long — explore cheaper designs. | Em dash | Payback is over N years. Try a cheaper material or fewer panels. (N diisi angka hasil) |
| Approximate — verify with a daylight simulation (e.g. Radiance) before using for certification. | Em dash | Approximate. Check with Radiance before using it for certification. |
| No single zone stands out — the facade’s new layers are broadly within their target ranges … | Em dash, “broadly” kabur | All layers are within target on the {orientasi} {w}×{h} m facade. |
| OTTV (W/m²) — lower is better → dan label sumbu “— higher/lower is better” | Em dash | OTTV (W/m²), lower is better |
| X/Y/Z envelope controls … corner-modified — see Aerodynamic Modifications … | Em dash di paragraf panjang | Pindahkan rujukan ke tautan “Sumber” di bawah paragraf |
| … computed entirely in the browser — no external model | Em dash | … computed in your browser. No external model is used. |

Catatan: teks HTML berbahasa Inggris. Bila antarmuka diubah ke bahasa Indonesia, aturan yang sama berlaku untuk terjemahannya.

## Aksesibilitas

Semua pasangan warna teks lolos WCAG AA (4,5:1) kecuali merah untuk teks kecil. Merah karena itu hanya dipakai untuk titik status, ikon, dan teks besar.

| Teks | Latar | Kontras | Status |
| --- | --- | --- | --- |
| `--text` #e8eefc | `--bg-card` #172238 | 13,66:1 | Lolos |
| `--text-muted` #9aa9c7 | `--bg-card` | 6,71:1 | Lolos |
| `--text-muted` | `--bg-raised` #2b3550 | 5,14:1 | Lolos |
| `--blue` #7fa8ff | `--bg-card` | 6,77:1 | Lolos |
| `--green` #6fd6a8 | `--bg-card` | 8,97:1 | Lolos |
| `--amber` #f2c14e | `--bg-card` | 9,46:1 | Lolos |
| `--red` #e0452f | `--bg-card` | 3,83:1 | Hanya teks ≥ 18 px atau ikon |
| `--bg-page` #0f1a2e | `--blue` (tombol utama) | 7,41:1 | Lolos |
| `--bg-page` | `--text` (tab aktif, tooltip) | 14,96:1 | Lolos |

Aturan lain:

- Status tidak boleh hanya dibedakan warna: lampu status selalu disertai label (Lolos, Perlu dicek, Gagal), chip perubahan selalu disertai tanda + atau −.
- Semua kontrol bisa dipakai dengan keyboard; fokus terlihat sebagai cincin 2 px `--blue` dengan jarak 2 px.
- Target klik minimal 36 px (tab pil) dan 24 px untuk elemen kecil seperti chip.
- Viewport 3D, grafik, dan overlay punya teks alternatif yang merangkum angka utamanya.
- Animasi (intro, kinetic sehari, tur) berhenti bila `prefers-reduced-motion` aktif.
- Skala heat map (biru → merah) tidak ramah buta warna merah-hijau; legenda selalu menampilkan angka minimum dan maksimum.

## Pertanyaan terbuka

- [ ] **Mode terang:** dipertahankan seperti HTML, atau cukup mode gelap seperti referensi?
- [ ] **Halaman landing:** ikut palet gelap aplikasi, atau tetap terang dengan aksen `#2438d6` seperti di HTML?
- [ ] **Bahasa antarmuka:** Inggris (seperti HTML), Indonesia, atau dua bahasa? Ini menentukan format angka (28,4 atau 28.4).
- [ ] **Merah untuk teks kecil:** tambah varian merah lebih terang agar lolos 4,5:1, atau merah hanya dipakai untuk ikon dan teks besar seperti sekarang?
- [ ] **Set ikon:** Lucide atau set lain dari referensi desain?
- [ ] **Font:** tetap Instrument Sans + Inter, atau mengikuti font referensi bila diketahui namanya?
- [ ] **Slot kartu promosi:** diisi ringkasan studi kasus (usulan), atau dihilangkan?
- [ ] **Lebar minimum:** aplikasi hanya untuk desktop/laptop, atau perlu versi tablet dan ponsel?
