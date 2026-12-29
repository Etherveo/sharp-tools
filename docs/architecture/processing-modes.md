# Mode Pemrosesan, Preset, dan Manipulasi

Seluruh antarmuka Sharp Tools (Core Engine, REST API, CLI, Google Drive, dan UI Web) mewajibkan pemilihan salah satu dari **4 mode pemrosesan eksplisit**. Tidak ada tebakan tersembunyi terhadap apakah dimensi atau format boleh berubah.

## 4 Mode Pemrosesan Eksplisit

| Mode | Dimensi | Format | Perilaku Engine |
| :--- | :--- | :--- | :--- |
| `resize-only` | Diubah ke target | Dipertahankan asli | Menjalankan `.resize(...)` (default `244x244` `fit: cover` jika target tidak diisi). Format output dipaksa sama dengan format input terdeteksi (PNG tetap PNG, JPEG tetap JPEG, WebP tetap WebP, dan seterusnya). |
| `convert-only` | Dipertahankan persis | Diubah ke `format` target | Tidak memanggil `.resize(...)` sama sekali. Cocok untuk konversi format dan/atau penyesuaian `quality`, `lossless`, dan `effort`. |
| `resize-convert` | Diubah ke target | Diubah ke `format` target | Menjalankan `.resize(...)` sekaligus mengonversi ke `format` target (jika `format` diisi `original` atau kosong, mengikuti format asli). |
| `optimize-only` | Dipertahankan persis | Dipertahankan asli | Tidak memanggil `.resize(...)` dan memaksa format sama dengan input. Fokus pada kompresi/quality dan penghapusan metadata (EXIF/ICC). |

## 8 Preset Resolusi

Didefinisikan pada `RESOLUTION_PRESETS` di `src/core/presets.ts`. Pencarian nama preset bersifat case-insensitive (`4k` dan `4K` sama-sama valid).

| Nama Preset | Lebar | Tinggi | Label |
| :--- | :--- | :--- | :--- |
| `244x244` | `244` | `244` | Square 244x244 |
| `avatar-128` | `128` | `128` | Avatar 128x128 |
| `480p` | `854` | `480` | SD 480p (854x480) |
| `720p` | `1280` | `720` | HD 720p (1280x720) |
| `1080p` | `1920` | `1080` | Full HD 1080p (1920x1080) |
| `1440p` | `2560` | `1440` | QHD 1440p (2560x1440) |
| `4K` | `3840` | `2160` | UHD 4K (3840x2160) |
| `banner-1280` | `1280` | `720` | Banner 1280x720 |

## 9 Preset Workflow

Didefinisikan pada `PROCESSING_PRESETS` di `src/core/presets.ts`. Preset workflow menggabungkan mode, resolusi, `fit`, format, quality, dan manipulasi dalam satu nama.

| Nama Preset | Mode | Resolusi & Fit | Format | Quality | Keterangan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `thumb-244` | `resize-convert` | `244x244`, `cover` | `webp` | `80` | Thumbnail persegi 244x244 WebP |
| `resize-244-only` | `resize-only` | `244x244`, `cover` | `original` | default | Resize 244x244 format asli |
| `convert-webp` | `convert-only` | asli | `webp` | `80` | Konversi WebP tanpa resize |
| `convert-avif` | `convert-only` | asli | `avif` | `65` | Konversi AVIF tanpa resize |
| `optimize-web` | `optimize-only` | asli | `original` | `82` | Optimasi format asli + strip metadata |
| `avatar-128-webp` | `resize-convert` | `avatar-128` (`128x128`), `cover` | `webp` | `82` | Avatar 128x128 WebP |
| `hd-720p-webp` | `resize-convert` | `720p` (`1280x720`), `inside` | `webp` | `82` | Fit di dalam 1280x720 WebP |
| `fullhd-1080p-jpeg` | `resize-convert` | `1080p` (`1920x1080`), `inside` | `jpeg` | `85` | Fit di dalam 1920x1080 JPEG |
| `banner-1280-webp` | `resize-convert` | `banner-1280` (`1280x720`), `cover` | `webp` | `82` | Banner 1280x720 WebP |

## Prioritas Target Resolusi dan Opsi Fit

Fungsi `resolveEffectiveResolution` mengevaluasi sumber target dimensi dalam urutan berikut:

1. **`preset`**: nama dari `RESOLUTION_PRESETS` (contoh `1080p`, `avatar-128`).
2. **`scale`**: persentase dari dimensi asli, bernilai `1` sampai `1000` (contoh `50` menghasilkan setengah lebar dan tinggi).
3. **`size`**: string `WxH` seperti `800x600` atau `800X600`, atau nama preset resolusi.
4. **`width` dan/atau `height`**: bilangan bulat positif dalam piksel. Jika hanya satu sisi diisi, sisi lainnya dihitung otomatis mengikuti aspek rasio asli.
5. **Default**: jika tidak ada satu pun parameter di atas, target menjadi `244x244`, `fit: 'cover'`, `position: 'center'`, `withoutEnlargement: false`.

### Opsi `fit`

- `cover` (default): memenuhi seluruh kotak target dan memotong sisi berlebih secara proporsional.
- `contain`: mempertahankan seluruh gambar di dalam kotak target, mengisi sisa ruang dengan `background`.
- `fill`: meregangkan gambar agar tepat memenuhi lebar dan tinggi target (mengabaikan aspek rasio).
- `inside`: memperkecil agar seluruh gambar masuk ke dalam kotak target tanpa memotong atau mengubah aspek rasio.
- `outside`: memperbesar/menyesuaikan agar dimensi terkecil memenuhi target tanpa memotong.

### Opsi `position`

- `center` (default): fokus pemotongan di tengah.
- `entropy`: fokus pada area dengan entropi/detail paling tinggi.
- `attention`: fokus pada area dengan saturasi, kontras, dan warna kulit tertinggi.

### Opsi Tambahan Resize

- `background`: warna latar (contoh `#ffffff` atau `#000000`) untuk ruang kosong pada mode `contain`.
- `withoutEnlargement`: jika `true`, gambar yang dimensi aslinya sudah lebih kecil dari target tidak akan diperbesar.

## Format Output dan Kontrol Encoding

| Format | Ekstensi Output | MIME Type | Parameter Utama |
| :--- | :--- | :--- | :--- |
| `original` | sesuai input | sesuai input | Mengikuti format asli hasil deteksi magic bytes. |
| `jpeg` | `jpg` | `image/jpeg` | `quality` (`1` sampai `100`), encoder `mozjpeg`. |
| `png` | `png` | `image/png` | `compressionLevel: 9`, `adaptiveFiltering`, `lossless` (menonaktifkan kuantisasi palette lossy), `quality`, `effort`. |
| `webp` | `webp` | `image/webp` | `quality` (`1` sampai `100`), `lossless`, `effort` (`0` sampai `6`). |
| `avif` | `avif` | `image/avif` | `quality` (`1` sampai `100`), `lossless`, `effort` (`0` sampai `9`). |
| `tiff` | `tiff` | `image/tiff` | `quality` (`1` sampai `100`), kompresi kompatibel Sharp. |
| `gif` | `gif` | `image/gif` | `effort` (`1` sampai `10`), dukungan input animasi GIF. |

## Manipulasi Tambahan

- `autoRotate` (default `true`): membaca tag orientasi EXIF dan memutar piksel secara otomatis agar gambar tegak.
- `stripMetadata` / `keepMetadata`: secara default Sharp menghapus metadata EXIF/ICC untuk menghemat ukuran file. Set `keepMetadata: true` (atau `stripMetadata: false`) jika metadata wajib dipertahankan.
- `grayscale`: mengonversi gambar ke skala abu-abu.
- `blur`: menerapkan blur Gaussian dengan sigma numerik.
- `sharpen`: `true` untuk penajaman standar atau angka sigma numerik.
- `flip`: membalik gambar secara vertikal (sumbu X).
- `flop`: membalik gambar secara horizontal (sumbu Y).

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Gambaran Arsitektur (`overview.md`)](overview.md)
- [Panduan CLI (`../guides/cli-usage.md`)](../guides/cli-usage.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
- [Panduan UI Web (`../guides/web-ui.md`)](../guides/web-ui.md)
