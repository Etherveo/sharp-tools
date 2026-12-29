# Panduan UI Web

Sharp Tools menyajikan antarmuka web sederhana, responsif, dan langsung siap pakai (tanpa build step frontend tambahan) pada alamat root server:

```text
http://localhost:3000/
```

File statis (`index.html`, `styles.css`, dan `app.js`) dilayani langsung dari direktori `public/` oleh Fastify `@fastify/static`.

## Header dan Status Sistem

Baris header atas menampilkan:

- Judul aplikasi **Sharp Tools** beserta deskripsi singkat.
- **Badge status autentikasi Google Drive** yang dimuat otomatis dari `GET /health` (menampilkan mode auth aktif dan apakah akses tulis tersedia).
- Tautan langsung ke dokumentasi interaktif **Swagger UI (`/docs`)**.

## Tab 1: Google Drive

Panel ini ditujukan untuk memeriksa dan memproses folder maupun file Google Drive:

1. Masukkan link Google Drive (semua 5 format link didukung) lalu klik **Periksa Link** untuk memanggil `GET /api/v1/drive/inspect`.
2. Kartu preview inspeksi menampilkan nama folder/file, tipe, jumlah gambar, total ukuran, badge auth/akses tulis, dan daftar file ringkas.
3. Pilih salah satu dari **4 mode pemrosesan eksplisit** (`resize-only`, `convert-only`, `resize-convert`, `optimize-only`). UI secara otomatis menonaktifkan:
   - Kontrol resolusi saat `convert-only` atau `optimize-only` dipilih.
   - Kontrol format saat `resize-only` atau `optimize-only` dipilih.
4. Atur target resolusi melalui dropdown preset (`244x244`, `avatar-128`, `480p`, `720p`, `1080p`, `1440p`, `4K`, `banner-1280`, atau `Custom`), input custom `width` dan `height`, serta input `scale` persen.
5. Atur `format`, slider `quality` (`1` sampai `100`), `fit`, `position`, warna `background` (muncul saat `fit` bernilai `contain`), dan checkbox `withoutEnlargement`.
6. Atur opsi Google Drive:
   - `outputTarget`: `drive` (upload balik ke Drive) atau `zip` (unduh sebagai arsip `.zip`).
   - `outputFolderName` (default `output`), `outputDriveUrl` opsional, `inPlace`, dan `suffix`.
   - Checkbox `recursive`, `skipExisting`, `overwrite`, dan `dryRun`.
7. Bila autentikasi aktif adalah API Key read-only (`canWrite === false`), UI menampilkan banner peringatan jujur yang menjelaskan bahwa upload balik ke Drive tidak diizinkan dan menyarankan pilihan output `zip`.
8. Klik **Proses Google Drive**: aplikasi mengirim `POST /api/v1/drive/process`, melakukan polling `GET /api/v1/jobs/:id` tiap 600 ms, menampilkan progress bar live, ringkasan (sukses, dilewati, gagal, ukuran sebelum vs sesudah, % hemat ruang), tautan folder Drive hasil (bila ada), tombol unduh ZIP (bila target `zip`), dan tabel status per file.

## Tab 2: Upload Gambar Langsung

Panel ini ditujukan untuk memproses satu gambar dari komputer pengguna:

1. Seret dan lepas file gambar ke area upload atau pilih lewat tombol file picker (tipe file divalidasi di sisi klien dan magic bytes tetap divalidasi penuh di server).
2. Pilih mode pemrosesan (`resize-only`, `convert-only`, `resize-convert`, atau `optimize-only`), target resolusi, format, quality, fit, position, background, dan `withoutEnlargement`.
3. Opsi manipulasi tambahan tersedia langsung: `grayscale`, `flip`, `flop`, `keepMetadata`, `blur`, dan `sharpen`.
4. Klik **Proses Gambar** untuk mengirim `POST /api/v1/images/process` dengan output biner.
5. Setelah selesai, UI menampilkan preview perbandingan gambar asli vs hasil, metrik dari header `X-Image-*` (dimensi, format, ukuran, persentase hemat ruang), dan tombol **Unduh Hasil**.

## Spesifikasi UX Popup Status Wajib (`#status-modal`)

Seluruh aksi asinkron dan proses panjang menggunakan satu modal status terpadu (`#status-modal`) dengan backdrop yang meredupkan seluruh layar.

| Status | Visual | Perilaku Penutupan |
| :--- | :--- | :--- |
| `processing` | Layar diredupkan (`rgba(15, 23, 42, 0.58)` + blur ringan) dengan spinner berputar dan pesan progres. | Tidak dapat ditutup oleh pengguna selama proses masih berjalan. |
| `success` | Isi popup **yang sama** berubah menjadi indikator sukses disertai countdown bar halus. | **Hilang otomatis tepat setelah 1,1 detik (1100 ms)**. |
| `warning` | Isi popup **yang sama** berubah menjadi peringatan (misalnya sebagian file gagal/dilewati atau mode read-only). | **Tetap tampil sampai ditutup pengguna** (tombol **Tutup** atau tombol `Escape`). |
| `error` | Isi popup **yang sama** berubah menjadi pesan error yang jelas. | **Tetap tampil sampai ditutup pengguna** (tombol **Tutup** atau tombol `Escape`). |

Timer auto-close untuk status `success` selalu dibersihkan dengan `clearTimeout` ketika status modal berubah atau modal dibuka ulang agar tidak terjadi penutupan tak terduga.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Mode Pemrosesan & Preset (`../architecture/processing-modes.md`)](../architecture/processing-modes.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Panduan Memulai (`getting-started.md`)](getting-started.md)
