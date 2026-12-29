# Panduan Pengujian Otomatis

Sharp Tools menggunakan **Vitest** (`vitest.config.ts`) pada environment Node.js dengan lokasi test di `tests/**/*.test.ts`.

## Menjalankan Pengujian dan Pemeriksaan

Pada Windows PowerShell, ganti `npm` dengan `npm.cmd`.

```bash
# 1. Pemeriksaan tipe TypeScript strict (tanpa emit file)
npm run typecheck

# 2. Kompilasi TypeScript ke dist/
npm run build

# 3. Menjalankan seluruh test suite sekali jalan
npm run test

# 4. Mode watch saat pengembangan
npm run test:watch
```

## Cakupan Pengujian Utama

Pengujian otomatis dirancang untuk membuktikan kontrak inti aplikasi:

1. **Core Engine (`resize-only` dan `convert-only`)**:
   - `resize-only` mengubah dimensi ke target dan mempertahankan format asli (contoh PNG tetap PNG, JPEG tetap JPEG).
   - `convert-only` mempertahankan dimensi asli secara persis dan mengubah format output (contoh ke WebP atau AVIF).
   - `resize-convert` mengubah dimensi sekaligus format output.
   - `optimize-only` mempertahankan dimensi dan format asli sambil menjalankan optimasi.
2. **Preset Resolusi dan Skala Persen**:
   - Resolusi preset (`224x224`, `avatar-128`, `480p`, `720p`, `1080p`, `1440p`, `4K`, `banner-1280`) dan pencarian case-insensitive.
   - Preset workflow (`thumb-224`, `resize-224-only`, `convert-webp`, `convert-avif`, `optimize-web`, dan lainnya).
   - Target custom `WxH`, width saja, height saja, default `224x224` `cover`, serta skala persen (`scale`).
3. **Validasi Magic Bytes dan Penolakan File Palsu**:
   - File teks/acak yang diberi ekstensi `.png` atau `.jpg` ditolak oleh `detectImageFromMagicBytes` dan engine melempar `UnsupportedMediaError` (`415`).
   - File melebihi batas dimensi atau piksel ditolak dengan `ValidationError` (`400`).
4. **Parser Link Google Drive (5 Format)**:
   - `https://drive.google.com/drive/folders/<ID>` (termasuk variasi `/u/0/` dan `?usp=sharing`).
   - `https://drive.google.com/file/d/<ID>/view` (termasuk `/edit`, `/preview`).
   - `https://drive.google.com/open?id=<ID>`.
   - `https://drive.google.com/uc?id=<ID>&export=download`.
   - ID polos alfanumerik (`10` sampai `128` karakter).
   - Penolakan string kosong, domain bukan Google Drive, dan ID malformed.
5. **Orkestrasi Google Drive (Unit Test & Mock)**:
   - Resolusi prioritas 3 jalur auth (`service-account` -> `oauth` -> `api-key` -> `none`).
   - Penolakan eksplisit `DRIVE_READ_ONLY` (`403`) saat mode API Key diminta mengunggah balik ke Google Drive.
   - Pemindaian rekursif, pembuatan/caching subfolder `output` tanpa duplikat, eksklusi folder output agar tidak diproses ulang, mode `inPlace` dengan suffix aman, `skipExisting`, `overwrite`, `dryRun`, output lokal, dan output ZIP plus `manifest.json`.
6. **Keamanan dan API**:
   - Proteksi SSRF (allowlist hostname, wildcard subdomain, blokir IP privat/loopback/link-local/IPv6 mapped).
   - Proteksi path traversal (`resolveSafePath`) dan sanitasi nama file Windows.
   - Endpoint REST Fastify, respons error konsisten, serta header `X-Image-*` dan `ETag`.

## Catatan Jujur Mengenai Batasan Pengujian Google Drive Live

Pengujian **langsung (live)** ke server Google Drive memerlukan kredensial Google Cloud nyata (Service Account JSON dengan folder yang di-share sebagai Editor, atau OAuth2 refresh token) maupun folder publik dengan API Key.

Karena kredensial asli tidak disertakan di repositori (demi keamanan), pengujian live terhadap jaringan Google tidak dijalankan secara otomatis dalam test suite lokal maupun CI. Sebagai gantinya, seluruh logika adaptor Google Drive (parser 5 format link, resolver auth, penolakan write pada mode API Key, penelusuran rekursif, eksklusi folder output, cache subfolder, skip/overwrite, dry-run, dan arsip ZIP) **dibuktikan melalui unit test dan mock client** tanpa memanggil server Google.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Panduan Memulai (`getting-started.md`)](getting-started.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Cache & Keamanan API (`../api/caching-and-security.md`)](../api/caching-and-security.md)
