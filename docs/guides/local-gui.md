# Panduan Local Studio GUI (`gui/`)

**Local Studio GUI** adalah antarmuka grafis lokal untuk **Sharp Tools** yang memudahkan pemrosesan batch folder lokal, upload gambar tunggal maupun batch ZIP, integrasi Google Drive, dan penerapan preset tanpa perlu menghafal flag terminal.

> **Baru pertama kali memakai GUI?** Ikuti tutorial praktis berurutan di [Panduan Langkah Demi Langkah Local Studio GUI (`step-by-step-gui.md`)](step-by-step-gui.md).

## Arsitektur Lapisan Terpisah (`gui/`)

Seluruh kode Local Studio GUI ditempatkan di dalam direktori terpisah `gui/` dan hanya **membungkus modul `src/` yang sudah ada tanpa mengubah** satu file pun di dalam `src/` maupun `public/`.

```text
gui/
├── launcher.ts       # Launcher terpadu (GUI bila tanpa argumen, CLI bila diberi subcommand)
├── server.ts         # Server Fastify lokal, mount /gui/, redirect / -> /gui/, buka browser
├── local-bridge.ts   # Plugin route lokal /api/v1/local/* (browse, scan, single, batch, open)
├── tsconfig.json     # Konfigurasi TypeScript terpisah (extends ../tsconfig.json, noEmit: true)
└── web/
    ├── index.html    # Markup Local Studio GUI (asset relatif ./styles.css dan ./app.js)
    ├── styles.css    # Tema studio terang editorial yang bersih dan responsif
    └── app.js        # Logika frontend ES module vanilla (tanpa build step tambahan)
```

- `gui/launcher.ts` mengekspor `decideLauncherMode()` untuk mengarahkan eksekusi `npm start` ke mode GUI (tanpa argumen atau argumen pertama `gui`) atau ke CLI `imgtool` melalui `createCliProgram()` dari `src/cli/index.ts`.
- `gui/server.ts` memanggil `buildServer()` dari `src/api/server.ts`, mendaftarkan plugin `localBridgeRoutes`, menyajikan `gui/web/` pada prefix `/gui/`, serta menangani opsi `--host`, `--port`, dan `--open`.
- `gui/local-bridge.ts` memakai ulang `executeSingleFile`, `executeBatchDirectory`, `processFieldsSchema`, `toProcessImageOptions`, `isSupportedImageExtension`, `sendSuccess`, serta kelas error standar dari `src/`.
- `gui/web/` tidak memerlukan proses build frontend tambahan dan memakai `textContent` untuk merender seluruh string dinamis guna mencegah XSS.

## Cara Menjalankan

> **Catatan Windows PowerShell:** bila `npm` atau `npx` terkena error `ExecutionPolicy` pada `npm.ps1`, gunakan **`npm.cmd`** dan **`npx.cmd`**.

| Kebutuhan | Perintah (Linux/macOS/Git Bash) | Perintah (Windows PowerShell) |
| :--- | :--- | :--- |
| Buka Local Studio GUI | `npm start` | `npm.cmd start` |
| Buka Local Studio GUI + browser otomatis | `npm run gui` | `npm.cmd run gui` |
| Buka Local Studio GUI dengan flag custom | `npm start -- gui --port 4000 --open` | `npm.cmd start -- gui --port 4000 --open` |
| Jalankan CLI lewat launcher terpadu | `npm start -- <perintah-cli>` | `npm.cmd start -- <perintah-cli>` |
| Jalankan REST API produksi (hasil build) | `npm run start:api` | `npm.cmd run start:api` |

Contoh penggunaan launcher terpadu untuk CLI `imgtool`:

```bash
# Windows PowerShell: ganti npm dengan npm.cmd
npm start -- --help
npm start -- preset list
npm start -- single ./foto.png ./hasil --mode resize-only --preset 1080p
npm start -- batch ./input ./output --mode resize-convert --preset 224x224 --format webp --recursive
npm start -- drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode convert-only --format webp
npm start -- serve --port 3000
```

Saat Local Studio GUI dijalankan tanpa flag `--host` dan tanpa environment variable `GUI_HOST`, server melakukan bind secara default ke `127.0.0.1` pada port `PORT` (default `3000`).

## Peta URL Saat Local Studio GUI Aktif

| Path URL | Tujuan |
| :--- | :--- |
| `http://127.0.0.1:3000/` | Mengarah otomatis (`302`) ke `/gui/` (begitu juga `/gui` menuju `/gui/`). |
| `http://127.0.0.1:3000/gui/` | **Local Studio GUI** dari `gui/web/`. |
| `http://127.0.0.1:3000/index.html` | **UI Web klasik** dari `public/` (tetap utuh tanpa perubahan). |
| `http://127.0.0.1:3000/docs` | Dokumentasi interaktif **Swagger UI**. |
| `http://127.0.0.1:3000/health` | Status kesehatan server dan status autentikasi Google Drive. |

Header atas Local Studio GUI juga menampilkan badge status autentikasi Google Drive (diambil dari `GET /health`) serta tautan cepat ke **Swagger API** (`/docs`) dan **UI Klasik** (`/index.html`).

## Panduan 4 Tab Local Studio GUI

### 1. Tab Batch Folder Lokal

Tab default untuk memproses direktori gambar langsung di komputer lokal:

- **Input & Output Folder**: diisi awal dari `GET /api/v1/local/info`. Setiap kolom memiliki tombol **Jelajahi...** yang membuka modal **Folder Browser** (`#folder-modal`).
- **Folder Browser Modal**: menampilkan daftar subfolder, jumlah gambar di folder aktif, sampel nama file, tombol **Naik 1 Level**, tombol **Daftar Drive** (khusus Windows untuk berpindah drive `A:\` sampai `Z:\`), dan tombol **Pilih Folder Ini**.
- **Pindai Folder**: memanggil `POST /api/v1/local/scan-folder` untuk menampilkan jumlah total gambar yang didukung, total ukuran, dan pratinjau daftar file (hingga 200 item pertama).
- **Mode & Kontrol Pemrosesan**: mendukung 4 mode eksplisit (`resize-convert`, `resize-only`, `convert-only`, `optimize-only`). UI otomatis menonaktifkan kontrol resolusi pada `convert-only`/`optimize-only` dan kontrol format pada `resize-only`/`optimize-only`. Tersedia 8 preset resolusi, `Custom` (`width`/`height`/`scale` %), `fit`, `position`, `background` (muncul saat `fit: contain`), `withoutEnlargement`, `format`, `quality` (1 sampai 100), `effort`, `lossless`, serta manipulasi (`autoRotate`, `grayscale`, `flip`, `flop`, `keepMetadata`, `blur`, `sharpen`).
- **Opsi Batch**: `recursive`, `concurrency`, `suffix`, `skipExisting`, `overwrite`, dan `dryRun`.
- **Perintah CLI Real-Time & Salin Perintah**: menampilkan perintah setara `npm start -- batch "<inputDir>" "<outputDir>" ...` yang selalu berubah mengikuti isi form. Tombol **Salin Perintah** menyalinnya ke clipboard agar mudah dipakai ulang atau diotomatisasi.
- **Hasil & Buka Folder Output**: tombol **Proses Folder Lokal** memanggil `POST /api/v1/local/batch-folder`, menampilkan ringkasan (`succeeded`, `skipped`, `failed`, durasi, lokasi output), dan menyediakan tombol **Buka Folder Output** untuk membuka direktori tujuan di file manager sistem operasi.

### 2. Tab Upload & Batch ZIP

Tab untuk memproses file yang dipilih langsung lewat drag-and-drop atau multi-file picker:

- Mendukung pemilihan satu maupun banyak gambar sekaligus dengan kontrol pemrosesan yang sama (4 mode + auto-disable, preset, custom dimensi/skala, format, quality, encoding, dan manipulasi).
- **1 file**: mengirim `POST /api/v1/images/process` (`responseType=binary`), menampilkan preview perbandingan gambar asli vs hasil, metrik dari header `X-Image-*`, serta tombol **Unduh Hasil**.
- **Lebih dari 1 file**: mengirim `POST /api/v1/images/batch` (`responseType=zip`), langsung mengunduh arsip `batch-result.zip`, dan menampilkan kartu ringkasan beserta tombol unduh ulang.

### 3. Tab Google Drive

Tab untuk memeriksa dan memproses folder maupun file Google Drive:

- Masukkan URL Google Drive (5 format link didukung) lalu klik **Periksa Link** untuk memanggil `GET /api/v1/drive/inspect`.
- Bila autentikasi aktif adalah API Key read-only (`canWrite === false`), banner peringatan tampil jelas beserta tombol pintas **Gunakan Output ZIP**.
- Atur mode, resolusi, format, dan opsi Drive (`outputTarget`, `outputFolderName`, `outputDriveUrl`, `inPlace`, `suffix`, `recursive`, `skipExisting`, `overwrite`, `dryRun`, `concurrency`).
- Setelah submit (`POST /api/v1/drive/process`), GUI mem-poll `GET /api/v1/jobs/:id` tiap 600 ms, menampilkan progress bar live, ringkasan hasil, tautan folder Drive hasil atau tombol unduh ZIP, serta tabel status per file.

### 4. Tab Galeri Preset

Menampilkan kartu visual untuk seluruh **9 preset workflow** dan **8 preset resolusi** yang diambil dari `GET /api/v1/images/presets`:

- Setiap kartu memiliki tombol **Pakai di Batch Lokal** dan **Pakai di Upload**.
- Sekali klik langsung mengisi parameter mode, resolusi, format, dan kualitas di form tujuan lalu memindahkan fokus ke tab terkait.

## Ringkasan Endpoint Bridge Lokal (`/api/v1/local/*`)

Seluruh endpoint ini menggunakan format envelope standar `{ success: true, data: ... }` dan `{ success: false, error: { code, message } }`.

| Method & Path | Payload Utama | Fungsi & Respons Singkat |
| :--- | :--- | :--- |
| `GET /api/v1/local/info` | - | Mengembalikan `cwd`, `defaultOutputDir`, `defaultSourceDir`, `platform`, dan `maxConcurrency`. |
| `POST /api/v1/local/browse-dir` | `{ dirPath? }` | Menjelajahi subfolder lokal (default `cwd`; di Windows mendukung `'__ROOTS__'` untuk daftar drive), mengembalikan `currentDir`, `parentDir`, `directories`, `imageCount`, dan maksimal 12 `sampleImages`. |
| `POST /api/v1/local/scan-folder` | `{ inputDir, recursive?, outputDir? }` | Memindai gambar yang didukung (`isSupportedImageExtension`), mengecualikan `outputDir` bila berada di dalam `inputDir`, dan mengembalikan `imageCount`, `totalBytes`, serta hingga 200 item preview `files`. |
| `POST /api/v1/local/single-file` | `{ inputPath, outputPath, ...processFields, suffix?, dryRun?, skipExisting?, overwrite? }` | Membungkus `executeSingleFile()` untuk memproses satu file lokal dan mengembalikan hitungan (`succeeded`, `skipped`, `failed`), path ter-resolve, `dryRun`, dan `durationMs`. |
| `POST /api/v1/local/batch-folder` | `{ inputDir, outputDir, ...processFields, recursive?, concurrency?, suffix?, dryRun?, skipExisting?, overwrite? }` | Membungkus `executeBatchDirectory()` untuk memproses satu folder secara paralel dan mengembalikan hitungan (`succeeded`, `skipped`, `failed`), path ter-resolve, `dryRun`, `recursive`, dan `durationMs`. |
| `POST /api/v1/local/open-folder` | `{ folderPath }` | Membuka folder lokal menggunakan utilitas OS (`explorer` di Windows, `open` di macOS, `xdg-open` di Linux) dan mengembalikan `{ opened: true, folderPath }`. |

> **Catatan Keamanan Bind Lokal:** Local Studio GUI secara default hanya melakukan bind ke antarmuka loopback **`127.0.0.1`** sehingga tidak terekspos ke jaringan luar. Endpoint `POST /api/v1/local/open-folder` juga secara otomatis dibatasi dan hanya diizinkan ketika server berjalan pada host loopback (`127.0.0.1`, `localhost`, atau `::1`). Bila server sengaja di-bind ke alamat non-loopback, permintaan `open-folder` ditolak eksplisit dengan error `SecurityError` (`403`).

Untuk proses `single-file` dan `batch-folder`, bridge lokal selalu menyimpan lalu memulihkan `process.exitCode` pada blok `finally` agar kegagalan satu permintaan tidak mencemari state proses server.

## Aturan UX Popup Status (`#status-modal`)

Seluruh operasi asinkron di Local Studio GUI menggunakan satu modal status terpadu (`#status-modal`) dengan latar belakang redup (`rgba(15, 23, 42, 0.58)` dan efek blur ringan):

| Status | Visual | Perilaku Penutupan |
| :--- | :--- | :--- |
| `processing` | Spinner berputar dan pesan progres di atas backdrop redup. | Terkunci selama proses masih berjalan (tidak dapat ditutup pengguna). |
| `success` | Isi popup **yang sama** berubah menjadi indikator sukses disertai countdown bar halus. | **Hilang otomatis tepat setelah 1,1 detik (1100 ms)**. |
| `warning` | Isi popup **yang sama** berubah menjadi peringatan (misalnya sebagian file dilewati/gagal atau auth read-only). | **Tetap tampil sampai ditutup pengguna**. |
| `error` | Isi popup **yang sama** berubah menjadi pesan error yang jelas. | **Tetap tampil sampai ditutup pengguna**. |

Setiap kali status modal berubah atau modal dibuka ulang, timer auto-close sebelumnya dibersihkan dengan `clearTimeout` agar tidak terjadi penutupan tak terduga.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Panduan Memulai (`getting-started.md`)](getting-started.md)
- [Panduan Langkah Demi Langkah GUI (`step-by-step-gui.md`)](step-by-step-gui.md)
- [Panduan CLI (`cli-usage.md`)](cli-usage.md)
- [Panduan UI Web Klasik (`web-ui.md`)](web-ui.md)
- [Mode Pemrosesan & Preset (`../architecture/processing-modes.md`)](../architecture/processing-modes.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
