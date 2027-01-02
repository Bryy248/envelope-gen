# Design: design system dan pedoman UI Envelope Gen

Dokumen hidup. Isinya design system yang **dipakai sekarang** di kode. Dasar awalnya spec #002 (desain visual dan
aturan copy); keputusan dan perubahan sesudahnya sudah digabung ke sini. Daftar spec: [specs/README.md](specs/README.md).

Terakhir diperbarui: 2 Jan 2027 (sampai spec #016; app iOS #013/#014/#016 di bagian "Aplikasi iOS").

Sumber kebenaran di kode: `envelope-gen/src/styles/tokens.css` (token), `app.css` (komponen), `landing.css`
(onboarding), `src/components/ui.tsx` (komponen React bersama), `src/render/theme.ts` (warna canvas/Three.js).

## Prinsip

1. **Angka di depan.** Hasil fisika (OTTV, hemat energi, sDA, biaya) tampil sebagai angka besar; penjelasan kecil di
   bawahnya. (#002)
2. **Permukaan padat, tanpa bayangan dan tanpa kaca.** Kedalaman dibedakan lewat warna permukaan. (#002)
3. **Warna dari HTML lama untuk tema gelap**, palet onboarding untuk tema terang; tidak ada warna baru tanpa spec. (#002,
   keputusan 23 Des 2026)
4. **Bahasa antarmuka Inggris**, angka dengan titik desimal di semua locale. Dokumen dan spec berbahasa Indonesia.
5. **Teks mengikuti no-ai-slop** (lihat Aturan copy).
6. **Platform web modern lebih dulu.** Untuk UI baru, cek skill `modern-web-guidance` sebelum menulis pola sendiri
   (lihat [../AGENTS.md](../AGENTS.md)).

## Tema

- Terang dan gelap; bawaan mengikuti sistem. Toggle matahari/bulan di header dan landing menyimpan pilihan
  (`envgen_color_scheme`) dan menulis `<meta name="color-scheme">`.
- Semua token tema memakai `light-dark()`. Jangan menulis warna mentah di komponen; pakai token.
- Canvas dan Three.js membaca palet dari `render/theme.ts`; halaman di-remount saat skema berganti.

## Token warna

| Token | Gelap | Terang | Dipakai untuk |
| --- | --- | --- | --- |
| `--bg-page` | `#0f1a2e` | `#f4f5f3` | Latar halaman |
| `--bg-card` | `#172238` | `#ffffff` | Kartu, sub-grup sidebar |
| `--bg-raised` | `#2b3550` | `#eef0ed` | Input, tab tidak aktif, tombol sekunder, stepper |
| `--hover` | `#36415f` | `#e2e5e1` | Hover tombol |
| `--line` | `rgba(160,185,240,.18)` | `#dfe2df` | Garis, pembatas, grid grafik |
| `--text` | `#e8eefc` | `#14181c` | Teks utama, angka KPI |
| `--text-muted` | `#9aa9c7` | `#5d656d` | Label, keterangan, sumbu |
| `--blue` | `#7fa8ff` | `#2438d6` | Aksen utama, tombol utama, fokus, seri data 1 |
| `--green` | `#6fd6a8` | `#1a7f52` | Lolos, penghematan, seri data 2 |
| `--amber` | `#f2c14e` | `#8a5a00` | Peringatan; maksimal satu sorotan amber per layar |
| `--red` | `#e0452f` | `#c0352a` | Gagal, hanya untuk ikon, titik status, teks besar |
| `--red-text` | `#ff8a77` | `#b3261e` | Merah untuk teks kecil (lolos kontras) |

Token pendukung: `--card-edge` (garis kartu di tema terang), `--primary-hover`, `--overlay`, `--row-hover`,
`--backdrop`. Landing memakai `--lg-*` (terang: `#fcfcfb`, `#14181c`, aksen `#2438d6`; gelap: palet studio).
Skala heat map overlay tetap dari fungsi `heat` HTML lama (biru → merah) demi pembacaan yang sama.

## Tipografi

- **Instrument Sans** (`--font-display`): judul halaman, judul kartu, angka KPI, judul section sidebar.
- **Inter** (`--font-ui`): teks UI, tabel, label.
- Angka di KPI, tabel, sumbu, dan input memakai `font-variant-numeric: tabular-nums`.
- Tidak memakai all caps kecuali singkatan (OTTV, SNI, DGP).

| Peran | Ukuran / tebal |
| --- | --- |
| Angka KPI | 48 px, 400, letter-spacing −0,02em; satuan 20 px muted |
| Judul halaman | 28 px, 500 |
| Judul kartu | 20 px, 500 (kartu kecil 16 px) |
| Judul section sidebar Manual | 15 px display |
| Teks UI | 14 px |
| Label, keterangan, chip | 12–13 px |

## Bentuk dan spasi

| Token | Nilai | Dipakai untuk |
| --- | --- | --- |
| `--radius-card` | 24 px | Kartu |
| `--radius-inner` | 16 px | Gambar, thumbnail, sel di dalam kartu |
| `--radius-pill` | 999 px | Tab, tombol, chip, input, stepper |
| `--radius-small` | 8 px | Tooltip, sel tabel, sub-grup |
| `--space-1` … `--space-8` | 4, 8, 12, 16, 20, 24, 32, 48 px | Semua jarak (kelipatan 4) |
| `--gap-grid` / `--pad-card` | 16 px / 24 px | Jarak antarkartu / padding kartu |

Tanpa `box-shadow` dan tanpa `backdrop-filter`. Lebar minimum yang didukung: desktop dan tablet (≥ 768 px).

## Komponen (`src/components/ui.tsx`)

| Komponen | Pedoman |
| --- | --- |
| `NavPills` | Navigasi bagian di header; `aria-current` pada bagian aktif |
| `PillTabs` | Segmented control (role `button` + `aria-pressed`), untuk mengganti mode tampilan. Aktif: latar `--text`, teks `--bg-page` |
| `Tabs` | Pola ARIA tabs dengan panel (Performance, Export); keyboard lewat focusgroup polyfill |
| `Card`, `KpiCard`, `DeltaChip`, `Status` | Kartu `--bg-card` radius 24. Chip perubahan selalu dengan tanda + / −; status selalu titik + label (bawaan Pass / Check / Fail; firmitas memakai OK / LOW / FAIL) |
| `Slider`, `Sliders` | Track 4 px, isi `--blue` lewat `--pct`, nilai di kanan label; `beginEdit` / `commitEdit` untuk undo |
| `Stepper` | Semua input angka. Pill 40 px di `--bg-raised`, tombol − / + bulat 32 px, angka 15 px tabular di tengah, satuan muted di dalam pill. Input teks dengan role `spinbutton` (titik desimal di semua locale), ↑/↓ menambah satu step, nilai di-clamp saat blur. Tombol − / + tidak masuk urutan Tab. Jangan memakai `<input type="number">` mentah |
| `Select`, `Check` | Select berbentuk pill dengan panah; checkbox dengan label yang bisa diklik |
| `Section`, `Group` | Accordion `<details>` native, **tidak eksklusif** (tanpa atribut `name`). `Section` = judul utama tanpa ikon/emoji, penanda chevron CSS di depan judul. `Group` di dalam `Section` menjadi sub-grup (latar `--bg-card`, garis 1 px `--line`, tanpa ikon). Animasi `::details-content` hanya di `prefers-reduced-motion: no-preference`. Buka grup dari kode dengan `revealGroup(id)` |
| `Dialog` | `<dialog>` native, modal, kartu di tengah dengan `--backdrop`. Lebar 720 px; dialog berisi tabel lebar (Sweet spots) 900 px lewat `dialog.dlg:has(.sweet)` (#012) |
| Kartu pilihan | Pilihan berupa kartu = `<label>` berisi radio langsung (guide `card`), misalnya `MaterialPicker` (#010). Radio transparan menutupi kartu; seleksi = border 2 px transparan yang berganti `--blue` lewat `:has(> :checked)` plus tanda ✓, fokus = outline 2 px. Jangan mengubah padding/border-width saat terpilih |
| Popover panel | `popover="auto"` + `popovertarget` (light dismiss, Escape). Ditempel ke tombolnya dengan `position-area` di dalam `@supports (position-area: block-end)`; browser tanpa anchor positioning memakai posisi tengah bawaan. Tanpa `role="menu"` dan `aria-haspopup`. Contoh: menu Render (`.render-panel`, lebar 320 px, `--bg-card`, garis `--line`, radius 16) (#007) |
| Toast | Pil di bawah tengah, `--bg-raised`, hilang setelah ±5 detik; maksimal 3 sekaligus |
| `Note` | Keterangan kecil muted di bawah kontrol |
| Ikon | lucide-react, 14–22 px, stroke 1,5 (2 untuk ikon kecil di tombol). Tidak ada emoji di judul, tab, atau tombol |

Tombol: tinggi 40 px (`.btn`), `.btn small` 30 px, `.btn primary` latar `--blue`. Target klik minimal 24 px; tab pil
36 px.

## Grafik dan overlay

- Grafik digambar di canvas lewat `useChart` (tinggi tetap, lebar mengikuti kontainer). Posisi titik untuk hover/klik
  disimpan di `useRef`.
- Garis tipis 2 px, grid `--line`, satu sumbu y (tanpa dual axis). Cluster memakai urutan `--blue`, `--green`,
  `--amber`, `--text-muted`. Pareto: titik front `--blue`, titik terpilih dengan cincin.
- Setiap canvas punya `role="img"` dan `aria-label` yang merangkum angka utamanya.
- Overlay viewport: legenda pil dengan nilai minimum dan maksimum; pilihan overlay berupa tab pil yang bisa digulir.
- Untuk grafik baru, pakai skill `dataviz` (pemilihan bentuk, validasi palet).
- Tren OTTV (#012): saat diarahkan, diklik, atau difokus, garis 2 px menampilkan bullet per titik (2,5 px, isi
  `--bg-card` + stroke `--blue`; terpilih 4 px isi `--blue`). Tooltip gelap (`--text` di atas `--bg-card`) memakai
  teks "Change n of m: v W/m² (±d)" dan tetap di dalam rail di kedua ujung. Hit area = pita vertikal per titik.
- Layer analisis (#008): warna diinterpolasi antar pusat panel (gradasi). Palet sequential tiap layer tetap; Wind load
  diverging dengan titik tengah netral di 0 (juga pada skala This facade). Legenda menulis ujung skala dalam satuan
  layer.
- Bidang data studio (#011, #015): garis kontur 8 tingkat (warna × 0,72). Bidang tidak transparan (warna = legenda),
  digambar hingga 4× grid solver dengan nilai bilinear. Garis arus opacity 0,6 di atas bidang; hujan = garis putih
  opacity 0,9. Judul studio di atas pelat `rgb(14 20 27 / 0.72)`, terbaca di kedua latar.
- Latar studio (#015): Studio = #0e141b dengan tanah #1c2630 (bawaan); Site = lingkungan #011. Pilihan lewat `PillTabs`
  "Background".

## Preview 3D (#007)

- Mode Elevation 3D bisa dirender mendekati foto lewat preset Off / Fast / Balanced / High. Layer data (Heat, Wind,
  Runoff, layer analisis) dan studio heat, wind & rain **tidak pernah** diberi tone mapping, bloom, fog, atau environment, karena
  warnanya adalah data.
- Dengan tone mapping aktif, warna material yang ditulis sebagai hex sRGB dikonversi ke linear lalu dikembalikan
  dengan pass gamma, sehingga warna material desain tetap terbaca.
- Exposure per mood: langit 0,38, overcast 0,62, studio 0,55, golden 0,6. Saat environment aktif, matahari langsung
  ×2,2 dan hemisphere 0,15 supaya bayangan tetap tegas.
- Satu checkbox per efek; setiap baris punya target klik setinggi 44 px.
- Material (#010):
  - tiap material punya tile warna prosedural 128² (brushed, smooth, grain, stone, clay, concrete, glaze) yang
    rata-rata warnanya tetap warna material;
  - 3D: 1 tile per meter, roughness/metalness dari `MATERIAL_INFO.look`;
  - 2D: pola yang sama.
- Mode layer: elemen typology matte dan tanpa tekstur, supaya warna data terbaca apa adanya (#008).
- Bayangan matahari memakai `bias −0.001` dan `normalBias 0.12` (tanpa garis acne) (#008).
- Studio (#011, #015): tetap tanpa efek render #007 (`RENDER_OFF`). Latar Studio gelap polos (bawaan) atau Site: langit
  dari matahari, rumput, paving, dan pohon low-poly di luar sektor depan fasad.

## Aturan copy

Berlaku untuk semua teks UI, toast, dokumentasi, dan spec. Dari #002 dan skill no-ai-slop.

1. Tanpa emoji di judul, tab, atau tombol.
2. Tanpa em dash di copy pendek (label, tombol, tooltip, keterangan satu kalimat). Pakai titik, koma, atau titik dua.
3. Lolos tes portabilitas: kalimat harus memuat fakta khusus Envelope Gen (angka, satuan, standar, nama fitur).
4. Angka mengalahkan kata sifat: "OTTV turun 48 %", bukan "performa jauh lebih baik".
5. Buang kata kosong (just, simply, actually, truly) dan kata terlarang skill (delve, leverage, robust, seamless, ...).
6. Kalimat aktif dengan kata kerja langsung. Tanpa kalimat promosi.
7. Toast hasil aksi menyebut apa yang berubah: "Bayesian best design applied: Open area 40 → 15. Undo reverts it."
8. Angka yang belum divalidasi diberi label "estimate" atau "not yet validated" (#004, #006).

## Aksesibilitas

- Kontras teks lolos WCAG AA 4,5:1; merah teks kecil memakai `--red-text`.
- Status tidak pernah hanya warna: selalu ada label atau tanda.
- Semua kontrol bisa dipakai dengan keyboard; fokus = cincin 2 px `--blue` berjarak 2 px (`:focus-visible`).
- Animasi (intro, kinetic sehari, tur, accordion, hujan studio) berhenti bila `prefers-reduced-motion` aktif; hujan
  menjadi satu frame diam (#011).
- Grafik tren OTTV bisa difokus dan dibaca dengan panah kiri/kanan; nilai diumumkan lewat live region (#012).
- Tanda ▲▼ di tabel Sweet spots disertai teks sr-only "better"/"worse" (#012).
- Heat map biru → merah tidak ramah buta warna; legenda selalu menampilkan angka.

## Aplikasi iOS

Sumber: #013, #014, #016.

- **Komponen sistem SwiftUI dan HIG:** `TabView` (`.sidebarAdaptable`), `NavigationStack`, `List`, `Form`, sheet dengan
  detent, `ContentUnavailableView`, `ProgressView` + Cancel, menu `Picker`, `PhotosPicker`, share sheet. Tombol memakai
  gaya sistem; **tanpa `.glassEffect`/`.buttonStyle(.glass)`** dan tanpa cabang `#available` untuk gaya: Liquid Glass
  muncul sendiri di iOS 26+.
- **Palet Solar & Tangerine:** `Solar` #F9D849, `Tangerine` #FB9649, `Ink` #141414.
  - Tombol utama (`.primaryAction()`): pil `PrimaryFill` (ink di terang, solar di gelap) dengan teks `OnPrimary`
    (putih / ink). Tombol sekunder di sebelahnya = `.bordered` dengan lebar yang sama.
  - `AccentColor` ink (terang) / solar (gelap); tab terpilih `TabAccent` #C2561A (terang, kontras ikon ≥ 3 : 1) /
    #FB9649 (gelap). Progress = gradasi solar → tangerine.
  - Status metrik: hijau/merah sistem + ikon + teks Pass/Fail.
- **Latar:** `BrandGradient` (`MeshGradient` 3×3, netral hangat + solar + tangerine, versi gelap cokelat tua; statis)
  lewat `.brandBackground()` di semua layar. Baris kartu `.regularMaterial` (`.cardRows()`); hero Check
  `ultraThinMaterial`, teks `.primary`.
- **Wizard:** progress bersegmen tanpa angka, selebar layar, tetap di bawah bar navigasi; bar tombol bawah transparan.
  Tab bar disembunyikan sampai hasil.
- **Pilihan Yes/No** (pre-qualifier): baris pil penuh; terpilih = isi `PrimaryFill` + `checkmark.circle`, lainnya
  material + `circle`; trait `isSelected`. Tidak memakai segmented control.
- **Pilih banyak** (Compare types, Saved Select): kartu/baris dengan `checkmark.circle.fill`, tepi aksen saat terpilih;
  bukan edit mode `List`.
- **Viewer desain:** segmented 2D/3D, menu layer, legenda low → high (skala warna sama dengan web), tombol full
  screen. Thumbnail tipe = elevasi asli tanpa teks kecil.
- **Tabel Compare:** satu kolom per tipe, nilai terbaik tebal + bintang + kata "best" (bukan hanya warna), Rupiah
  ringkas "Rp 15.3 M" dengan label VoiceOver angka penuh.
- **Copy:** bahasa Inggris, satu kalimat per baris, satuan di label ("Width (m)"), angka Rp dengan titik ribuan,
  angka teknis dan koordinat dengan titik desimal. Tanpa badge berulang: "Not validated yet" cukup satu baris di atas
  metrik. Estimasi diberi keterangan ("Estimate, not a financing offer.", "Indicative only. Not an assessment.").
- **Aksesibilitas:** label VoiceOver per metrik ("OTTV 30.2 W/m², passes goal ≤ 35 W/m²"), judul baris sebagai label
  dan subjudul sebagai hint, progress dibaca "Step n of N", pilihan dengan trait `isSelected`, teks panjang
  (penjelasan Learn) turun baris dan bisa digulir.
