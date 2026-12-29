# AGENTS.md: petunjuk untuk agent

Baca file ini dulu. Isinya aturan kerja, letak dokumen, dan dua alur instruksi user (**new change** dan **merge
change**).

## Proyek

Envelope Gen: studio fasad dan selubung bangunan berbasis browser (React + TypeScript, tanpa backend), porting dari
`legacy/Envelope G Alpha – Building Envelope & Facade Studio.html`. Aplikasi ada di `envelope-gen/`; deploy ke Vercel
dilakukan user sendiri.

## Urutan baca

| File | Kapan dibaca |
| --- | --- |
| [docs/tech.md](docs/tech.md) | Selalu, sebelum menyentuh kode: stack, arsitektur, store, job, tes, gotcha |
| [docs/flow.md](docs/flow.md) | Saat mengubah alur, halaman, atau perilaku yang dilihat user |
| [docs/design.md](docs/design.md) | Saat mengubah UI, teks, warna, komponen, grafik |
| [docs/specs/README.md](docs/specs/README.md) | Untuk mencari spec asal sebuah fitur, nomor spec berikutnya, dan statusnya |
| `docs/specs/#NNN - ….md` | Detail keputusan, asumsi, dan riwayat satu perubahan |
| `envelope-gen/BUGS.md` | Sebelum "memperbaiki" angka aneh: bisa jadi sengaja disalin demi paritas |

Dokumen hidup (tech, flow, design) = kondisi **sekarang**. Spec = riwayat **per perubahan**. Kalau keduanya berbeda,
kode adalah acuan; laporkan perbedaannya ke user.

## Aturan wajib

1. **Jangan pernah `git commit` atau `git push`**, juga lokal. User commit sendiri. Jangan deploy.
2. **Bahasa:** balas user dalam bahasa Indonesia. Teks UI aplikasi dalam bahasa Inggris. Dokumen dan spec dalam bahasa
   Indonesia.
3. **Paritas angka:** desain yang tidak memakai fitur baru harus tetap bit-exact dengan HTML lama (golden test).
   Parameter baru harus opsional dengan nilai bawaan netral. Jangan mengubah file di `legacy/` atau data golden tanpa
   diminta.
4. **Tanpa feature flag** kecuali user memintanya; fitur baru langsung tampil.
5. **`src/core/` tetap murni** (tanpa React, DOM, store). Tanpa `any` di core.
6. **UI:** pakai skill `modern-web-guidance` sebelum membuat pola UI baru, ikuti [docs/design.md](docs/design.md),
   dan tulis teks sesuai skill `no-ai-slop` (tanpa emoji di judul, tanpa em dash di copy pendek, kalimat memuat fakta
   spesifik). Balasan yang mengirim perubahan UI diakhiri bagian `### Modern Web Guidance` (guide yang dipakai, atau
   kalimat jujur bahwa tidak ada guide yang cocok).
7. **Jangan mengarang angka.** Asumsi diberi label "estimate"; keputusan berbasis riset dicatat dengan sumbernya di
   spec.
8. **Lapor apa adanya:** sebut tes yang gagal beserta penyebabnya, dan langkah yang dilewati.

## Gerbang kualitas (dari `envelope-gen/`)

```sh
npx tsc -b --noEmit && npx eslint src && npx vitest run && npx vite build
pkill -f "vite --port"; npx playwright test --project=chrome   # ±12 menit, golden bit-exact + e2e
```

Semua harus lolos sebelum melapor selesai. Gotcha tes ada di [docs/tech.md](docs/tech.md#tes-dan-gerbang-kualitas).

## Alur instruksi user

### "new change: …"

1. Baca registry, ambil nomor berikutnya (nomor terakhir + 1, tiga digit).
2. Versi: pakai versi yang disebut user. Kalau tidak disebut, pakai versi spec terakhir di registry dan sebutkan di
   balasan supaya user bisa mengoreksi.
3. Salin [docs/specs/_TEMPLATE.md](docs/specs/_TEMPLATE.md) menjadi `docs/specs/#NNN - vX.Y - Nama perubahan.md`
   (nama singkat dalam bahasa Indonesia). Isi dari permintaan user dan dari kode saat ini; tulis hal yang belum jelas di
   "Pertanyaan terbuka" beserta usulan jawabannya.
4. Tambah baris di registry dengan status **Draft**.
5. Laporkan ringkasan spec dan pertanyaan terbuka ke user. **Kerjakan kode setelah user setuju** (status
   **Approved** → **In progress**), kecuali user langsung meminta dikerjakan.
6. Setelah kode selesai dan semua gerbang lolos: isi "Catatan implementasi", status **Done**. Dokumen hidup belum
   diubah pada tahap ini.

### "merge change" (atau "merge change #NNN")

1. Tanpa nomor: ambil semua spec berstatus **Done**. Dengan nomor: spec itu saja.
2. Bandingkan isi spec dan kode dengan [docs/tech.md](docs/tech.md), [docs/flow.md](docs/flow.md), dan
   [docs/design.md](docs/design.md). Perbarui hanya bagian yang benar-benar berubah, tulis kondisi akhirnya (bukan
   riwayat), dan tambahkan nomor spec di kolom/kalimat "Sumber" bagian itu. Perbarui tanggal "Terakhir diperbarui".
3. Isi "Catatan merge" di spec (bagian dokumen mana yang diubah), ubah status ke **Merged** dengan tanggal, dan
   perbarui registry (status dan kolom dokumen terdampak).
4. Laporkan ke user dokumen apa saja yang berubah. Jangan commit.

### Laporan bug dari user

Cari fitur di registry dan spec asalnya, lalu baca bagian "Keputusan" dan "Catatan implementasi" spec itu sebelum
mengubah kode. Fitur #006 memakai `S.vx`: bila `S.vx` tidak ada, hasil harus sama dengan legacy.

## Peta folder

```
AGENTS.md                 file ini
CLAUDE.md                 memuat AGENTS.md untuk Claude Code
docs/
  tech.md flow.md design.md   dokumen hidup
  specs/                  #NNN - vX.Y - Nama.md, README.md (registry), _TEMPLATE.md
legacy/                   HTML lama (acuan golden, jangan diubah)
envelope-gen/             aplikasi (src/, tests/, BUGS.md, README.md)
```
