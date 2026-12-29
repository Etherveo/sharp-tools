# Panduan Penggunaan CLI (`imgtool`)

CLI Sharp Tools dibangun menggunakan **Commander** dan berbagi core engine yang sama dengan REST API dan UI Web.

## Cara Menjalankan

> **Catatan Windows PowerShell:** bila `npm` atau `npx` terkena error `ExecutionPolicy` pada `npm.ps1`, gunakan **`npm.cmd`** dan **`npx.cmd`**.

- **Lewat launcher terpadu**: `npm start -- <subcommand> [opsi]` (Windows PowerShell: `npm.cmd start -- <subcommand> [opsi]`). Tanpa argumen, `npm start` membuka **Local Studio GUI** di `http://127.0.0.1:3000/gui/`.
- **Dari source TypeScript**: `npm run cli -- <subcommand> [opsi]` (Windows PowerShell: `npm.cmd run cli -- <subcommand> [opsi]`).
- **Setelah build**: `node dist/cli/index.js <subcommand> [opsi]`.
- **Global (setelah `npm link`)**: `imgtool <subcommand> [opsi]`.

Contoh cepat memakai launcher terpadu:

```bash
npm start -- --help
npm start -- preset list
npm start -- single ./foto.png ./hasil --mode resize-only --preset 1080p
npm start -- batch ./input ./output --mode resize-convert --preset 224x224 --format webp --recursive
npm start -- drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode convert-only --format webp
npm start -- serve --port 3000
```

Contoh rinci di bawah menggunakan `imgtool`; Anda selalu dapat menggantinya dengan `npm start --` (`npm.cmd start --`) atau `npm run cli --` (`npm.cmd run cli --`).

## Ringkasan Subcommand

| Subcommand | Fungsi |
| :--- | :--- |
| `single <input> <output>` | Memproses satu file gambar lokal. |
| `batch <inputDir> <outputDir>` | Memproses seluruh gambar di dalam direktori lokal secara paralel. |
| `drive <driveUrl>` | Memproses folder atau file gambar langsung dari Google Drive. |
| `preset list` | Menampilkan daftar 8 preset resolusi dan 9 preset workflow. |
| `preset apply <presetName> <input> <output>` | Menerapkan preset workflow pada satu file atau direktori. |
| `serve` | Menjalankan server REST API dan UI Web Fastify. |

## Variasi Target Resolusi

Berlaku pada `single`, `batch`, dan `drive`:

| Flag | Contoh | Keterangan |
| :--- | :--- | :--- |
| `--preset <nama>` | `--preset 1080p` | Memakai preset resolusi (`224x224`, `avatar-128`, `480p`, `720p`, `1080p`, `1440p`, `4K`, `banner-1280`). |
| `--size <WxH>` | `--size 800x600` | Dimensi custom `WxH` atau nama preset resolusi (contoh `--size 720p`). |
| `--width <px>` | `--width 640` | Lebar saja; tinggi otomatis mengikuti aspek rasio asli (atau digabung dengan `--height`). |
| `--height <px>` | `--height 480` | Tinggi saja; lebar otomatis mengikuti aspek rasio asli (atau digabung dengan `--width`). |
| `--scale <persen>` | `--scale 50` | Skala persen dari ukuran asli (`1` sampai `1000`). |

Opsi pelengkap resize & encoding: `--fit <cover|contain|fill|inside|outside>`, `--position <center|entropy|attention>`, `--background <hex>`, `--without-enlargement`, `--format <original|jpeg|png|webp|avif|tiff|gif>`, `--quality <1-100>`, `--lossless`, `--effort <0-9>`.

Opsi manipulasi tambahan: `--grayscale`, `--blur <sigma>`, `--sharpen [sigma]`, `--flip`, `--flop`, `--keep-metadata`, `--no-auto-rotate`.

## 1. Perintah `single`

Memproses satu gambar ke file atau direktori tujuan:

```bash
# Resize saja ke preset 1080p (format asli dipertahankan)
imgtool single ./foto.png ./hasil --mode resize-only --preset 1080p

# Resize custom WxH dengan fit contain dan background putih
imgtool single ./foto.jpg ./hasil --mode resize-only --size 800x600 --fit contain --background "#ffffff"

# Width saja (menjaga aspek rasio) dan tanpa memperbesar gambar kecil
imgtool single ./foto.png ./hasil --mode resize-only --width 640 --without-enlargement

# Height saja (menjaga aspek rasio)
imgtool single ./foto.png ./hasil --mode resize-only --height 480

# Skala persen 50% dari dimensi asli
imgtool single ./foto.png ./hasil --mode resize-only --scale 50

# Konversi saja ke WebP tanpa resize
imgtool single ./foto.png ./hasil --mode convert-only --format webp --quality 80

# Resize + konversi dengan fokus attention, grayscale, dan sharpen
imgtool single ./foto.jpg ./hasil --mode resize-convert --preset 720p --fit cover --position attention --format avif --quality 65 --grayscale --sharpen

# Optimasi saja (dimensi & format tetap, strip metadata)
imgtool single ./foto.jpg ./hasil --mode optimize-only --quality 82
```

## 2. Perintah `batch`

Memproses direktori lokal secara paralel dengan progress bar real-time dan isolasi error per file:

```bash
# Rekursif dengan concurrency 4, resize-convert ke 224x224 WebP q80
imgtool batch ./input ./output --mode resize-convert --width 224 --height 224 --fit cover --format webp --quality 80 --concurrency 4 --recursive

# Konversi seluruh gambar ke AVIF tanpa mengubah dimensi
imgtool batch ./input ./output --mode convert-only --format avif --quality 70

# Mode simulasi dry-run (tidak menulis file ke disk)
imgtool batch ./input ./output --mode resize-only --size 720p --dry-run

# Lewati file yang sudah ada di folder output
imgtool batch ./input ./output --mode resize-only --preset 1080p --skip-existing

# Timpa file yang sudah ada dan beri suffix custom
imgtool batch ./input ./output --mode optimize-only --overwrite --suffix _opt
```

## 3. Perintah `drive`

Memproses langsung folder atau file Google Drive menggunakan 5 format link yang didukung (lihat [Ringkasan Google Drive](../drive/overview.md)):

```bash
# Default: hasil masuk ke subfolder "output" di dalam folder input, rekursif
imgtool drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode resize-only --preset 720p --recursive

# Custom nama subfolder output di dalam folder input
imgtool drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode convert-only --format webp --output-folder hasil-webp

# Kirim hasil ke folder output Google Drive yang terpisah
imgtool drive "https://drive.google.com/drive/folders/INPUT_ID" --output-drive "https://drive.google.com/drive/folders/OUTPUT_ID" --mode resize-convert --size 1080p --format webp --concurrency 4

# Mode in-place aman dengan suffix agar file asli tidak tertimpa
imgtool drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode resize-only --width 800 --in-place --suffix _800w

# Output lokal (aman digunakan saat auth API Key bersifat read-only)
imgtool drive "https://drive.google.com/drive/folders/PUBLIC_ID" --mode convert-only --format webp --local-output ./hasil-drive

# Output arsip ZIP (aman digunakan saat auth API Key bersifat read-only)
imgtool drive "https://drive.google.com/drive/folders/PUBLIC_ID" --mode resize-convert --preset 224x224 --format webp --zip-output ./hasil-drive.zip

# Simulasi dry-run, skip-existing, atau overwrite di Drive
imgtool drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode optimize-only --dry-run
imgtool drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode optimize-only --skip-existing
imgtool drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode optimize-only --overwrite
```

> **Catatan API Key:** Jika `GOOGLE_DRIVE_AUTH_MODE=api-key` dan Anda tidak memberi `--local-output` atau `--zip-output`, perintah akan berhenti dengan error eksplisit `DRIVE_READ_ONLY` karena API Key tidak memiliki izin upload ke Google Drive.

## 4. Perintah `preset`

```bash
# Menampilkan seluruh preset resolusi dan preset workflow
imgtool preset list

# Menerapkan preset workflow pada satu file atau direktori
imgtool preset apply thumb-224 ./foto.jpg ./hasil
imgtool preset apply resize-224-only ./input ./output
imgtool preset apply convert-webp ./input ./output
imgtool preset apply optimize-web ./input ./output
```

## 5. Perintah `serve`

```bash
# Jalankan REST API & UI Web memakai konfigurasi .env
imgtool serve

# Override port dan host
imgtool serve --port 4000 --host 127.0.0.1
```

## Laporan Ringkasan Akhir

Setelah proses selesai, CLI mencetak ringkasan berikut:

- Jumlah file **berhasil**, **dilewati**, dan **gagal**.
- Total ukuran **sebelum** vs **sesudah** pemrosesan.
- **Persentase hemat ruang** dan total durasi.
- **Lokasi output**, termasuk tautan folder Google Drive hasil bila menggunakan target `drive`.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Panduan Memulai (`getting-started.md`)](getting-started.md)
- [Panduan Local Studio GUI (`local-gui.md`)](local-gui.md)
- [Mode Pemrosesan & Preset (`../architecture/processing-modes.md`)](../architecture/processing-modes.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
