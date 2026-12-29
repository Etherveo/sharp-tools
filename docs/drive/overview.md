# Ringkasan Integrasi Google Drive

Sharp Tools memakai pustaka resmi `googleapis` (Drive API v3) sehingga Anda cukup memberikan link Google Drive sebagai direktori input sekaligus (opsional) direktori output.

## 5 Format Link Google Drive yang Didukung

Parser `parseDriveLink` di `src/drive/parser.ts` mengenali 5 format berikut dan menolak string kosong, domain non-Drive, atau ID yang tidak valid:

| # | Format | Contoh | Hint Tipe |
| :--- | :--- | :--- | :--- |
| 1 | Folder URL | `https://drive.google.com/drive/folders/<ID>` (termasuk `/drive/u/0/folders/<ID>`, `/mobile/folders/<ID>`, `?usp=sharing`) | `folder` |
| 2 | File URL | `https://drive.google.com/file/d/<ID>/view` (termasuk `/edit`, `/preview`, `/u/0/file/d/<ID>/view`) | `file` |
| 3 | Open URL | `https://drive.google.com/open?id=<ID>` | `unknown` |
| 4 | UC URL | `https://drive.google.com/uc?id=<ID>&export=download` | `file` |
| 5 | ID polos | `1AbCdeFgHiJkLmNoPqRsTuVwXyZ012345` (`^[A-Za-z0-9_-]{10,128}$`) | `unknown` |

Saat tipe adalah `unknown`, layanan `DriveImageService` otomatis mengecek metadata `mimeType` dari Drive API v3 untuk memastikan apakah ID tersebut berupa folder atau file.

## Strategi Output

| Strategi | Cara Mengaktifkan | Perilaku |
| :--- | :--- | :--- |
| **Subfolder default `output`** | Default (hanya isi link folder input) | Membuat subfolder `output` di dalam folder input (nama dapat diubah lewat `outputFolderName`, `--output-folder`, atau `GOOGLE_DRIVE_DEFAULT_OUTPUT_FOLDER`). |
| **Folder output terpisah** | `outputDriveUrl` / `--output-drive` | Mengunggah seluruh hasil ke folder Google Drive lain sambil meniru struktur subfolder relatif. |
| **Mode in-place aman** | `inPlace: true` / `--in-place` | Menulis hasil di folder yang sama dengan suffix otomatis (misalnya `_resized`, `_webp`, `_avif`, `_jpg`, `_optimized`) atau suffix custom agar file asli **tidak tertimpa**. |
| **Output lokal** | `localOutputDir` / `--local-output` | Menyimpan file hasil ke disk lokal sambil meniru struktur subfolder. Aman dipakai bersama auth API Key read-only. |
| **Output arsip ZIP** | `outputTarget: 'zip'` / `--zip-output` | Mengemas seluruh gambar hasil (dengan path subfolder relatif) ditambah file `manifest.json` ke dalam satu file `.zip`. Aman dipakai bersama auth API Key read-only. |

## Pemindaian Rekursif dan Eksklusi Folder Output

- Aktifkan opsi rekursif (`recursive: true` / `--recursive`) untuk menelusuri seluruh subfolder bertingkat. Struktur subfolder hasil selalu mengikuti struktur folder aslinya.
- Folder output dikecualikan **berdasarkan nama maupun ID** saat memindai input sehingga file hasil tidak pernah diproses ulang secara tidak sengaja.
- Pencatatan `visited` mencegah loop tak terbatas bila terjadi referensi folder melingkar.
- Cache promise subfolder mencegah pembuatan folder duplikat saat beberapa worker paralel mengunggah ke subfolder yang sama.

## Kontrol Konflik, Simulasi, dan Isolasi Error

- **`skipExisting`**: melewati file jika nama file output sudah ada di lokasi tujuan (status `skipped`).
- **`overwrite`**: menimpa file tujuan yang sudah ada (memiliki prioritas di atas `skipExisting`).
- **`dryRun`**: melakukan simulasi penuh tanpa membuat folder, menulis file, atau mengunggah ke Drive.
- **Isolasi error per file**: jika satu file gagal diunduh atau gagal di-decode (misalnya magic bytes palsu), file lain tetap diproses hingga selesai dan hasil akhir mencantumkan status per file (`succeeded`, `skipped`, `failed`).

## Pembatasan Read-Only pada Mode API Key

Jika mode autentikasi aktif tidak memiliki izin tulis (`canWrite === false`, yaitu mode **API Key**), dan pengguna meminta `outputTarget: 'drive'`, `DriveImageService` langsung menolak dengan `DriveReadOnlyError` (HTTP `403`, kode `DRIVE_READ_ONLY`) beserta panduan alternatif ke `zip`, `local`, atau konfigurasi Service Account / OAuth2.

Lihat langkah lengkap konfigurasi ketiga jalur autentikasi di [Setup Auth Google Drive (`auth-setup.md`)](auth-setup.md).

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Setup Auth Google Drive (`auth-setup.md`)](auth-setup.md)
- [Panduan CLI (`../guides/cli-usage.md`)](../guides/cli-usage.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
- [Panduan UI Web (`../guides/web-ui.md`)](../guides/web-ui.md)
- [Panduan Pengujian (`../guides/testing.md`)](../guides/testing.md)
