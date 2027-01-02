# Registry spec

Satu baris per spec, urut nomor. Format nama file: `#NNN - vX.Y - Nama perubahan.md` (nomor 3 digit, naik terus,
tidak pernah dipakai ulang). Cara membuat dan menggabungkan spec ada di [../../AGENTS.md](../../AGENTS.md); kerangkanya
di [_TEMPLATE.md](_TEMPLATE.md).

Catatan tautan: karakter `#` di nama file harus ditulis `%23` di tautan Markdown, dan spasi `%20`.

| No | Versi | Nama | Status | Tanggal | Label lama | Dokumen hidup yang terdampak |
| --- | --- | --- | --- | --- | --- | --- |
| [#001](%23001%20-%20v1%20-%20Porting%20ke%20React%20TypeScript.md) | v1 | Porting ke React TypeScript | Merged | 22–23 Des 2026 | "v1", spec porting | tech, flow |
| [#002](%23002%20-%20v1%20-%20Desain%20visual%20dan%20aturan%20copy.md) | v1 | Desain visual dan aturan copy | Merged | 22–23 Des 2026 | design.md (export) | design |
| [#003](%23003%20-%20v1.1%20-%20Fitur%20lanjutan.md) | v1.1 | Fitur lanjutan (precedent bentuk, fix metric, hapus Cities, CFD 3D, Ground truth) | Merged | 23 Des 2026 | "v2" | tech, flow, design |
| [#004](%23004%20-%20v1.1%20-%20Peningkatan%20fasad%20eksisting%20dan%20deliverable%20klien.md) | v1.1 | Peningkatan fasad eksisting dan deliverable klien | Merged | 23 Des 2026 | "v3" | tech, flow |
| [#005](%23005%20-%20v1.1%20-%20Studio%20angin%20dan%20panas%203D.md) | v1.1 | Studio angin dan panas 3D | Merged | 23 Des 2026 | "v4" | tech, flow |
| [#006](%23006%20-%20v1.1%20-%20Kustomisasi%20panel%20per%20tipe.md) | v1.1 | Kustomisasi panel per tipe (Variation & Optimize, sidebar Manual) | Merged | 28 Des 2026 | "v5" | tech, flow, design |
| [#007](%23007%20-%20v1.1%20-%20Preview%203D%20photoreal.md) | v1.1 | Preview 3D photoreal (checklist efek render) | Merged | 29 Des 2026 | - | tech, flow, design |
| [#008](%23008%20-%20v1.1%20-%20Gradasi%20layer%20analisis%202D%20dan%203D.md) | v1.1 | Gradasi layer analisis 2D dan 3D | Merged | 30 Des 2026 | - | tech, flow, design |
| [#009](%23009%20-%20v1.1%20-%20Variation%20dan%20Optimize%20mengubah%20geometri.md) | v1.1 | Variation dan Optimize mengubah geometri | Merged | 30 Des 2026 | - | tech, flow |
| [#010](%23010%20-%20v1.1%20-%20Material%20fasad%20pasaran.md) | v1.1 | Material fasad pasaran | Merged | 30 Des 2026 | - | tech, flow, design |
| [#011](%23011%20-%20v1.1%20-%20Studio%20panas,%20angin,%20dan%20limpasan%20hujan.md) | v1.1 | Studio panas, angin, dan limpasan hujan | Merged | 30 Des 2026 | - | tech, flow, design |
| [#012](%23012%20-%20v1.1%20-%20Find%20sweet%20spots.md) | v1.1 | Find sweet spots | Merged | 30 Des 2026 | - | tech, flow, design |
| [#013](%23013%20-%20iOS%20v1.0%20-%20Aplikasi%20iOS%20Cek%20Fasad.md) | iOS v1.0 | Aplikasi iOS Cek Fasad (Quickstart, foto, Compare; sinkron iCloud) | In progress (merge sebagian 2 Jan 2027) | 1 Jan 2027 | - | tech, flow, design |
| [#014](%23014%20-%20iOS%20v1.0%20-%20Role%20dan%20onboarding.md) | iOS v1.0 | Role dan onboarding (4 role, izin di onboarding, ganti role) | In progress (merge sebagian 2 Jan 2027) | 1 Jan 2027 | - | tech, flow, design |
| [#015](%23015%20-%20v1.1%20-%20Tampilan%20studio%20kembali%20gelap.md) | v1.1 | Tampilan studio kembali gelap (latar Studio/Site, bidang data jernih) | Merged | 1–2 Jan 2027 | - | tech, flow, design |
| [#016](%23016%20-%20iOS%20v1.0%20-%20Fitur%20tambahan%20per%20role.md) | iOS v1.0 | Fitur tambahan per role (cicilan, pre-qualifier, brief klien, preset, multi-unit, sertifikasi, mode belajar) | Merged | 2 Jan 2027 | - | tech, flow, design |

Perubahan kecil tanpa spec yang sudah digabung ke dokumen hidup (28 Des 2026): tombol apply di Insights memberi
umpan balik dan titik PCA bisa diklik; semua input angka memakai `Stepper`. Keduanya tercatat di tech, flow, dan design.

Status yang dipakai: **Draft** (sedang ditulis / menunggu jawaban), **Approved** (siap dikerjakan), **In progress**,
**Done** (kode selesai dan tes lolos, dokumen hidup belum diperbarui), **Merged** (dokumen hidup sudah diperbarui),
**Dropped**.
