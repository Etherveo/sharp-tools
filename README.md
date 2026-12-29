# Sharp Tools

Engine pemrosesan gambar modular berbasis **Node.js (TypeScript)** dan **Sharp** dengan satu core engine murni yang dipakai bersama oleh **RESTful API (Fastify)**, **CLI (Commander)**, **UI Web**, dan integrasi **Google Drive**.

Repositori: [https://github.com/Etherveo/sharp-tools](https://github.com/Etherveo/sharp-tools)

## Fitur Utama

- **Satu core engine murni (`src/core/`)**: bebas dari logika HTTP/CLI, dipakai bersama oleh API, CLI, UI Web, dan Google Drive.
- **4 mode pemrosesan eksplisit**: `resize-only`, `convert-only`, `resize-convert`, dan `optimize-only`.
- **Target resolusi lengkap**: 8 preset (`224x224`, `avatar-128`, `480p`, `720p`, `1080p`, `1440p`, `4K`, `banner-1280`), 9 preset workflow (`thumb-224`, `resize-224-only`, `convert-webp`, `convert-avif`, `optimize-web`, dll.), custom `WxH`, width/height saja, serta skala persen (`1` sampai `1000`). Default: `224x224`, `fit: cover`.
- **Integrasi Google Drive (3 jalur auth)**: dukung 5 format link Drive, subfolder output otomatis (`output`), folder output terpisah, mode in-place aman dengan suffix, output lokal, dan arsip ZIP.
- **REST API Fastify + Swagger UI**: upload tunggal/batch, transformasi on-the-fly dengan cache LRU+disk dan `ETag`, job async (`202`) maupun sinkron (`wait=true`), dan Swagger UI di HTTP `/docs`.
- **CLI `imgtool` (Commander)**: `single`, `batch`, `drive`, `preset`, dan `serve` lengkap dengan progress bar real-time, `--dry-run`, `--skip-existing`, `--overwrite`, dan `--suffix`.
- **Local Studio GUI (`gui/`)**: lapisan antarmuka lokal terpisah (tanpa mengubah `src/` maupun `public/`) dengan 4 tab (Batch Folder Lokal + Folder Browser modal + perintah CLI real-time, Upload & Batch ZIP, Google Drive, dan Galeri Preset), dilayani di `/gui/` dan bind default ke `127.0.0.1`.
- **UI Web klasik di `/index.html`**: tab Google Drive dan upload gambar langsung dengan popup status terpadu (`processing` redup + spinner, `success` auto-close 1,1 detik, `warning`/`error` tetap tampil sampai ditutup).
- **Keamanan berlapis**: validasi magic bytes, batas ukuran/piksel/dimensi, proteksi SSRF allowlist dan blokir IP privat, path traversal/symlink guard, CORS, rate limit, dan API Key opsional.

## Quickstart

Prasyarat: **Node.js 20+** (diuji pada Node.js 24).

> **Catatan Windows PowerShell:** bila `npm` atau `npx` terkena error `ExecutionPolicy` pada `npm.ps1`, gunakan **`npm.cmd`** dan **`npx.cmd`**.

```bash
git clone https://github.com/Etherveo/sharp-tools.git
cd sharp-tools

# Instal dependency (Windows PowerShell: npm.cmd install)
npm install

# Salin konfigurasi environment (PowerShell: Copy-Item .env.example .env)
cp .env.example .env

# Typecheck, build, test, lalu jalankan Local Studio GUI
npm run typecheck
npm run build
npm run test
npm run start
```

Saat Local Studio GUI aktif (`npm start` tanpa argumen, default bind `127.0.0.1`):

- Buka `http://127.0.0.1:3000/gui/` untuk **Local Studio GUI** (path `/` otomatis mengarah `302` ke `/gui/`).
- Buka `http://127.0.0.1:3000/index.html` untuk **UI Web klasik**.
- Buka `http://127.0.0.1:3000/health` untuk status server dan auth Google Drive.
- Buka `http://127.0.0.1:3000/docs` untuk **Swagger UI**.

Alternatif lain: `npm run gui` membuka Local Studio GUI sekaligus mencoba membuka browser otomatis (`--open`), `npm start -- <perintah-cli>` meneruskan argumen ke CLI `imgtool`, dan `npm run start:api` menjalankan server REST API produksi dari hasil build (`node dist/api/index.js`).

## Struktur Folder Proyek

```text
sharp-tools/
├── .env.example              # Template variabel environment (tanpa kredensial asli)
├── .gitignore                # Mengecualikan .env, key JSON, cache, temp, output, dist, node_modules
├── package.json              # Dependencies, bin imgtool, script dev/build/start/cli/test/typecheck
├── tsconfig.json             # TypeScript strict (ESM NodeNext)
├── vitest.config.ts          # Konfigurasi Vitest
├── README.md                 # Ringkasan proyek ini
├── docs/                     # Dokumentasi Markdown modular (terpisah dari Swagger UI /docs)
│   ├── README.md             # Peta dokumentasi utama
│   ├── architecture/         # overview.md, processing-modes.md
│   ├── guides/               # getting-started.md, local-gui.md, step-by-step-gui.md, cli-usage.md, web-ui.md, testing.md
│   ├── api/                  # rest-reference.md, caching-and-security.md
│   └── drive/                # overview.md, auth-setup.md
├── gui/                      # Lapisan Local Studio GUI terpisah (membungkus src/ tanpa mengubahnya)
│   ├── launcher.ts           # Launcher terpadu (GUI tanpa argumen, CLI bila diberi subcommand)
│   ├── server.ts             # Server lokal Fastify + mount /gui/ + redirect / ke /gui/
│   ├── local-bridge.ts       # Endpoint bridge lokal /api/v1/local/*
│   ├── tsconfig.json         # Konfigurasi TypeScript khusus gui/ (noEmit: true)
│   └── web/                  # Frontend statis Local Studio GUI (index.html, styles.css, app.js)
├── public/                   # UI Web klasik statis (index.html, styles.css, app.js)
├── src/
│   ├── config/               # Parsing & validasi environment dengan Zod
│   ├── core/                 # Pure Sharp engine, types, presets
│   ├── utils/                # Errors, magic bytes, concurrency, hash, security, logger
│   ├── drive/                # Parser link, 3 jalur auth, client Drive v3, service
│   ├── api/                  # Server Fastify, route v1, cache, job manager, Swagger
│   └── cli/                  # CLI Commander (imgtool)
└── tests/                    # Test otomatis Vitest (unit test, keamanan, mock Drive, API)
```

## Ringkasan 3 Jalur Auth Google Drive

Prioritas saat `GOOGLE_DRIVE_AUTH_MODE=auto`: `service-account` -> `oauth` -> `api-key` -> `none`.

| Jalur | Baca | Tulis / Upload Balik | Keterangan Singkat |
| :--- | :--- | :--- | :--- |
| **Service Account** | Ya (folder di-share) | Ya (role **Editor**) | Cocok untuk server/otomasi. Simpan JSON key di path env dan pastikan masuk `.gitignore`. |
| **OAuth2** | Ya (Drive sendiri) | Ya | Isi `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, dan `GOOGLE_OAUTH_REFRESH_TOKEN`. |
| **API Key** | Hanya folder publik | **Tidak (read-only)** | Upload balik ditolak eksplisit dengan error `DRIVE_READ_ONLY` (`403`). Gunakan output lokal atau ZIP. |

Langkah setup lengkap ada di [Setup Auth Google Drive](docs/drive/auth-setup.md).

## Contoh Cepat CLI dan `curl`

### CLI (Windows PowerShell: ganti `npm` dengan `npm.cmd`)

Anda dapat menjalankan CLI lewat launcher terpadu `npm start -- ...` (alternatif dari `npm run cli -- ...` maupun binary global `imgtool`):

```bash
# Bantuan dan daftar preset lewat launcher terpadu
npm start -- --help
npm start -- preset list

# Satu file: resize saja ke 1080p (format asli tetap)
npm start -- single ./foto.png ./hasil --mode resize-only --preset 1080p

# Batch rekursif: resize + konversi ke 224x224 WebP q80
npm start -- batch ./input ./output --mode resize-convert --width 224 --height 224 --fit cover --format webp --quality 80 --concurrency 4 --recursive

# Google Drive: simpan hasil ke subfolder "output" (atau pakai --zip-output / --local-output untuk mode API Key)
npm start -- drive "https://drive.google.com/drive/folders/FOLDER_ID" --mode convert-only --format webp --output-folder hasil-webp

# Jalankan server API saja (alternatif: npm run start:api untuk hasil build produksi)
npm start -- serve --port 3000
```

### REST API (`curl`)

```bash
# Health check dan daftar preset
curl -s http://localhost:3000/health
curl -s http://localhost:3000/api/v1/images/presets

# Proses satu gambar (output biner WebP)
curl -D - -X POST http://localhost:3000/api/v1/images/process \
  -F "file=@./foto.png" -F "mode=resize-convert" -F "preset=224x224" -F "format=webp" -F "quality=80" \
  -o ./hasil.webp

# Inspeksi & proses Google Drive (async 202)
curl -s "http://localhost:3000/api/v1/drive/inspect?url=https%3A%2F%2Fdrive.google.com%2Fdrive%2Ffolders%2FFOLDER_ID"
curl -i -X POST http://localhost:3000/api/v1/drive/process -H "Content-Type: application/json" \
  -d '{"driveUrl":"https://drive.google.com/drive/folders/FOLDER_ID","mode":"resize-convert","preset":"720p","format":"webp","outputTarget":"drive"}'
```

## Batasan Pengujian Google Drive Live

Pengujian live ke server Google Drive memerlukan kredensial GCP nyata atau folder publik dengan API Key. Tanpa kredensial di lingkungan lokal/CI, seluruh logika Google Drive (parser 5 format link, auth resolver, guard read-only, rekursif, eksklusi folder output, `skipExisting`, `overwrite`, `dryRun`, dan output ZIP) diverifikasi melalui **unit test dan mock**. Lihat [Panduan Pengujian](docs/guides/testing.md).

## Peta Dokumentasi (Relevant Documents)

Seluruh dokumentasi rinci dibagi rapi di dalam folder [`docs/`](docs/README.md) (terpisah dari Swagger UI pada endpoint HTTP `/docs`):

| Dokumen | Isi Utama |
| :--- | :--- |
| [Peta Dokumentasi (`docs/README.md`)](docs/README.md) | Indeks lengkap, struktur `docs/`, dan tautan cepat berdasarkan kebutuhan. |
| [Gambaran Arsitektur (`docs/architecture/overview.md`)](docs/architecture/overview.md) | Arsitektur modular 6 modul, prinsip pure core engine, dan diagram alur data. |
| [Mode Pemrosesan & Preset (`docs/architecture/processing-modes.md`)](docs/architecture/processing-modes.md) | 4 mode eksplisit, 8 preset resolusi, 9 preset workflow, target custom, fit, format, dan manipulasi. |
| [Panduan Memulai (`docs/guides/getting-started.md`)](docs/guides/getting-started.md) | Prasyarat, catatan Windows `npm.cmd`/`npx.cmd`, tabel lengkap `.env`, dan script `package.json` (`start`, `gui`, `start:api`). |
| [Panduan Local Studio GUI (`docs/guides/local-gui.md`)](docs/guides/local-gui.md) | Lapisan `gui/`, launcher terpadu, 4 tab (Batch Lokal, Upload & ZIP, Drive, Galeri Preset), bridge lokal, dan aturan popup status. |
| [Panduan Langkah Demi Langkah GUI (`docs/guides/step-by-step-gui.md`)](docs/guides/step-by-step-gui.md) | Tutorial berurutan (`Langkah 1` sampai `Langkah 10`) untuk resize massal folder dataset lokal (termasuk `224x224` CNN), plus ringkasan tab lain dan troubleshooting. |
| [Panduan CLI (`docs/guides/cli-usage.md`)](docs/guides/cli-usage.md) | Panduan lengkap `imgtool` (`npm start -- ...`, `npm run cli -- ...`, `imgtool`): `single`, `batch`, `drive`, `preset`, `serve`. |
| [Panduan UI Web Klasik (`docs/guides/web-ui.md`)](docs/guides/web-ui.md) | Panduan UI klasik di `/index.html` dan spesifikasi UX popup status (`1,1s` auto-close success, persistent warning/error). |
| [Panduan Pengujian (`docs/guides/testing.md`)](docs/guides/testing.md) | Cara menjalankan test/typecheck/build, cakupan unit test, mock Drive, dan batasan uji live. |
| [Referensi REST API (`docs/api/rest-reference.md`)](docs/api/rest-reference.md) | Referensi seluruh endpoint Fastify, contoh `curl` lengkap, dan Swagger UI `/docs`. |
| [Cache & Keamanan API (`docs/api/caching-and-security.md`)](docs/api/caching-and-security.md) | LRU+disk cache, `ETag`/`304`, SSRF allowlist, path traversal, magic bytes, CORS, API key, rate limit. |
| [Ringkasan Google Drive (`docs/drive/overview.md`)](docs/drive/overview.md) | 5 format link Drive, strategi output (subfolder, separate, in-place suffix, lokal, ZIP), rekursif & eksklusi. |
| [Setup Auth Google Drive (`docs/drive/auth-setup.md`)](docs/drive/auth-setup.md) | Panduan langkah demi langkah Service Account, OAuth2, dan API Key secara jujur beserta batasannya. |
