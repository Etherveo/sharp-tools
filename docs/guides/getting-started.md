# Panduan Memulai (Instalasi dan Konfigurasi)

Panduan ini menjelaskan prasyarat, instalasi dependency, konfigurasi `.env`, dan seluruh script `package.json` untuk menjalankan Sharp Tools di lingkungan lokal maupun server.

## Prasyarat

- **Node.js 20+** (proyek ini diuji menggunakan **Node.js 24**).
- **npm** (ikut terpasang bersama Node.js).
- Koneksi internet saat menjalankan instalasi pertama agar `sharp` dapat mengunduh binary native `libvips` yang sesuai sistem operasi.

## Catatan Penting Windows PowerShell

Pada beberapa sistem Windows, kebijakan eksekusi PowerShell (`ExecutionPolicy`) memblokir `npm.ps1` atau `npx.ps1`. Bila Anda menemui error seperti `cannot be loaded because running scripts is disabled on this system`, selalu gunakan wrapper `.cmd`:

- Ganti `npm` menjadi **`npm.cmd`** (contoh: `npm.cmd install`, `npm.cmd run build`, `npm.cmd run test`).
- Ganti `npx` menjadi **`npx.cmd`** (contoh: `npx.cmd tsc --noEmit`).

## Langkah Instalasi

### Linux / macOS / Git Bash

```bash
git clone https://github.com/Etherveo/sharp-tools.git
cd sharp-tools
npm install
cp .env.example .env
```

### Windows PowerShell

```powershell
git clone https://github.com/Etherveo/sharp-tools.git
cd sharp-tools
npm.cmd install
Copy-Item .env.example .env
```

Setelah menyalin `.env.example` menjadi `.env`, sesuaikan nilainya. File `.env` dan file kredensial JSON sudah didaftarkan di `.gitignore` sehingga aman dari commit tidak sengaja.

## Referensi Variabel Environment

Semua variabel berikut divalidasi oleh Zod pada `src/config/index.ts`.

### Server dan Logging

| Variabel | Default | Keterangan |
| :--- | :--- | :--- |
| `PORT` | `3000` | Port server HTTP Fastify (`1` sampai `65535`). |
| `HOST` | `0.0.0.0` | Hostname atau alamat IP bind server. |
| `NODE_ENV` | `development` | Mode environment: `development`, `production`, atau `test`. |
| `BASE_URL` | `http://localhost:3000` | URL dasar server (slash penutup otomatis dirapikan). |
| `LOG_LEVEL` | `info` | Level log Pino: `fatal`, `error`, `warn`, `info`, `debug`, `trace`, atau `silent`. |

### Batas Pemrosesan dan Nilai Default

| Variabel | Default | Keterangan |
| :--- | :--- | :--- |
| `MAX_FILE_SIZE_MB` | `25` | Ukuran maksimum satu file input dalam MB (`1` sampai `1024`). |
| `MAX_BATCH_FILES` | `50` | Batas jumlah file dalam satu permintaan batch API (`1` sampai `1000`). |
| `MAX_INPUT_PIXELS` | `100000000` | Batas total piksel (`width * height`) untuk mencegah decompression bomb. |
| `MAX_DIMENSION` | `16384` | Batas maksimum lebar atau tinggi gambar input dalam piksel. |
| `MAX_CONCURRENCY` | `4` | Batas default worker paralel (`1` sampai `64`). |
| `DEFAULT_QUALITY` | `80` | Kualitas default encoder gambar (`1` sampai `100`). |
| `DEFAULT_EFFORT` | `4` | Level effort default encoder (`0` sampai `9`). |

### Direktori dan Cache

| Variabel | Default | Keterangan |
| :--- | :--- | :--- |
| `CACHE_DIR` | `./.cache` | Direktori disk cache untuk hasil `/api/v1/images/transform`. |
| `OUTPUT_DIR` | `./output` | Direktori output default pemrosesan lokal. |
| `SOURCE_DIR` | `./assets` | Direktori sumber lokal yang diizinkan untuk transformasi parameter `src`. |
| `TEMP_DIR` | `./.tmp` | Direktori file sementara (seperti arsip `.zip` job Google Drive). |
| `CACHE_MAX_ITEMS` | `200` | Kapasitas maksimum cache LRU dalam memori. |
| `CACHE_TTL_MS` | `3600000` | Waktu kedaluwarsa cache dalam milidetik (default 1 jam). |

### Keamanan

| Variabel | Default | Keterangan |
| :--- | :--- | :--- |
| `CORS_ORIGIN` | `*` | `*` untuk semua origin, atau daftar origin dipisahkan koma. |
| `API_KEY` | kosong | Jika diisi, endpoint API yang dilindungi mewajibkan API key. |
| `RATE_LIMIT_MAX` | `100` | Maksimum request per jendela waktu rate limit. |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Durasi jendela rate limit dalam milidetik. |
| `TRANSFORM_URL_ALLOWLIST` | kosong | Daftar hostname (exact atau wildcard `*.example.com`) untuk fetch URL remote. Kosong berarti fetch remote dinonaktifkan. |

### Integrasi Google Drive

| Variabel | Default | Keterangan |
| :--- | :--- | :--- |
| `GOOGLE_DRIVE_AUTH_MODE` | `auto` | Mode auth: `auto`, `service-account`, `oauth`, `api-key`, atau `none`. |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | kosong | Path file JSON key Service Account. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | kosong | Isi JSON key Service Account dalam satu string. |
| `GOOGLE_OAUTH_CLIENT_ID` | kosong | OAuth2 Client ID dari Google Cloud Console. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | kosong | OAuth2 Client Secret dari Google Cloud Console. |
| `GOOGLE_OAUTH_REDIRECT_URI` | `http://localhost:3000/oauth2callback` | Redirect URI OAuth2. |
| `GOOGLE_OAUTH_REFRESH_TOKEN` | kosong | Refresh token OAuth2. |
| `GOOGLE_DRIVE_API_KEY` | kosong | API key Google Cloud (**read-only** untuk folder publik). |
| `GOOGLE_DRIVE_DEFAULT_OUTPUT_FOLDER` | `output` | Nama default subfolder output di dalam folder input Drive. |

## Script `package.json`

| Script | Perintah | Fungsi |
| :--- | :--- | :--- |
| `dev` | `npm run dev` | Menjalankan server Fastify mode development (`tsx watch src/api/index.ts`). |
| `build` | `npm run build` | Mengompilasi TypeScript ke `dist/` (`tsc`). |
| `start` | `npm run start` | Launcher terpadu (`tsx gui/launcher.ts`): tanpa argumen membuka **Local Studio GUI** di `http://127.0.0.1:3000/gui/`; dengan argumen (`npm start -- <perintah-cli>`) meneruskan ke CLI `imgtool`. |
| `start:api` | `npm run start:api` | Menjalankan server REST API produksi dari hasil build (`node dist/api/index.js`). |
| `gui` | `npm run gui` | Membuka Local Studio GUI sekaligus mencoba membuka browser otomatis (`tsx gui/server.ts --open`). |
| `cli` | `npm run cli -- <argumen>` | Menjalankan CLI langsung dari source TypeScript (`tsx src/cli/index.ts`). |
| `test` | `npm run test` | Menjalankan seluruh test Vitest sekali jalan (`vitest run`). |
| `test:watch` | `npm run test:watch` | Menjalankan Vitest dalam mode watch. |
| `typecheck` | `npm run typecheck` | Memeriksa tipe TypeScript di `src/` dan `gui/` tanpa emit file (`tsc --noEmit && tsc -p gui/tsconfig.json --noEmit`). |

## Verifikasi Instalasi Cepat

```bash
# Windows PowerShell: ganti npm menjadi npm.cmd
npm run typecheck
npm run build
npm run test
npm run start
```

Saat Local Studio GUI aktif (`npm run start`, default bind `127.0.0.1`):

- Local Studio GUI: `http://127.0.0.1:3000/gui/` (path `/` otomatis mengarah `302` ke `/gui/`).
- UI Web klasik: `http://127.0.0.1:3000/index.html`
- Health Check: `http://127.0.0.1:3000/health`
- Swagger UI: `http://127.0.0.1:3000/docs`

Untuk menjalankan REST API produksi saja (hasil build `dist/`), gunakan `npm run start:api` (Windows PowerShell: `npm.cmd run start:api`).

## Menggunakan Binary `imgtool`

Field `bin` pada `package.json` memetakan perintah `imgtool` ke `./dist/cli/index.js`. Anda dapat menjalankan CLI dengan salah satu cara berikut (ganti `npm` dengan `npm.cmd` bila memakai Windows PowerShell yang membatasi `npm.ps1`):

- Lewat launcher terpadu: `npm start -- --help`
- Langsung dari source (tanpa build): `npm run cli -- --help`
- Langsung via Node (setelah `npm run build`): `node dist/cli/index.js --help`
- Link global lokal: `npm link` lalu jalankan `imgtool --help`

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Panduan Local Studio GUI (`local-gui.md`)](local-gui.md)
- [Panduan CLI (`cli-usage.md`)](cli-usage.md)
- [Panduan UI Web (`web-ui.md`)](web-ui.md)
- [Panduan Pengujian (`testing.md`)](testing.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Cache & Keamanan API (`../api/caching-and-security.md`)](../api/caching-and-security.md)
