# Caching dan Keamanan API

Dokumen ini merinci mekanisme caching transformasi gambar serta lapisan keamanan yang diterapkan di seluruh Sharp Tools (`src/utils/hash.ts`, `src/utils/mime.ts`, `src/utils/security.ts`, dan middleware Fastify).

## Caching Transformasi (`/api/v1/images/transform`)

Endpoint transformasi on-the-fly dirancang agar hasil identik tidak diproses ulang oleh Sharp:

1. **Canonical SHA-256 Cache Key (`createCanonicalHash`)**: seluruh parameter transformasi (sumber `src`/`url`, `mode`, resolusi, `fit`, `position`, `format`, `quality`, `lossless`, `effort`, dan manipulasi) diserialisasi secara kanonik (urutan kunci objek diurutkan) lalu di-hash dengan SHA-256.
2. **Dua lapis cache (LRU + Disk)**:
   - Memori (`lru-cache`) dikonfigurasi oleh `CACHE_MAX_ITEMS` (default `200`) dan `CACHE_TTL_MS` (default `3600000` ms / 1 jam).
   - Disk cache disimpan di `CACHE_DIR` (default `./.cache`) agar bertahan lintas restart server.
3. **Header `ETag` dan `Cache-Control`**:
   - Setiap respons menyertakan `ETag` hasil `createETag` dan header `Cache-Control`.
   - Jika klien mengirim `If-None-Match` yang cocok dengan `ETag`, server mengembalikan `304 Not Modified` tanpa mengirim ulang body gambar.

## Validasi Magic Bytes (Anti File Palsu)

Fungsi `detectImageFromMagicBytes` di `src/utils/mime.ts` memeriksa signature byte asli buffer, bukan ekstensi file atau header `Content-Type`:

| Format | Signature Byte |
| :--- | :--- |
| JPEG | `FF D8 FF` |
| PNG | `89 50 4E 47 0D 0A 1A 0A` |
| WebP | `RIFF` pada byte `0..3` dan `WEBP` pada byte `8..11` |
| GIF | `GIF87a` atau `GIF89a` |
| TIFF | Little-endian (`49 49 2A 00`) atau big-endian (`4D 4D 00 2A`) |
| AVIF | Box `ftyp` pada byte `4..7` dengan brand `avif`, `avis`, `mif1`, atau `msf1` |

File dengan signature tidak dikenal ditolak dengan `UnsupportedMediaError` (HTTP `415`, kode `UNSUPPORTED_MEDIA_TYPE`).

## Batas Ukuran, Dimensi, dan Piksel (Anti Decompression Bomb)

Sebelum Sharp melakukan decode penuh, engine menerapkan batas dari `src/config/index.ts`:

- `MAX_FILE_SIZE_MB` (default `25` MB)
- `MAX_BATCH_FILES` (default `50` file per request batch)
- `MAX_INPUT_PIXELS` (default `100000000` piksel, diteruskan ke `limitInputPixels` Sharp)
- `MAX_DIMENSION` (default `16384` piksel per sisi)

## Proteksi SSRF pada URL Remote (`validateRemoteUrl`)

Saat `GET /api/v1/images/transform?url=...` menerima URL remote:

1. Hanya protokol `http:` dan `https:` yang diizinkan.
2. Kredensial tertanam di URL (`https://user:pass@host/...`) ditolak.
3. Jika `TRANSFORM_URL_ALLOWLIST` kosong, seluruh fetch URL remote dinonaktifkan.
4. Hostname wajib cocok dengan entri allowlist (exact match atau wildcard subdomain `*.example.com`).
5. Hasil resolusi DNS diperiksa untuk memblokir seluruh IP privat dan reserved:
   - IPv4: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10` (CGNAT), `127.0.0.0/8` (loopback), `169.254.0.0/16` (link-local), `172.16.0.0/12`, `192.168.0.0/16`, `224.0.0.0/4` (multicast), dan `240.0.0.0/4` (reserved).
   - IPv6: `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, serta IPv4-mapped IPv6 (`::ffff:a.b.c.d`) yang mengarah ke IPv4 privat.

Pelanggaran melempar `SecurityError` (HTTP `403`, kode `SECURITY_ERROR`).

## Proteksi Path Traversal dan Symlink (`resolveSafePath`)

Seluruh akses path lokal (seperti parameter `src` dan output lokal):

- Menolak karakter null byte (`\0`).
- Memastikan hasil `path.resolve(baseDir, targetPath)` tetap berada di dalam `baseDir`.
- Menggunakan `fs.realpathSync` pada path terdekat yang sudah ada untuk mencegah pelarian keluar direktori melalui symlink.

Selain itu, `sanitizeFilename` membersihkan karakter ilegal dan karakter kontrol serta memberi awalan `_` pada nama tercadang Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`).

## CORS, API Key Opsional, dan Rate Limiting

- **CORS (`CORS_ORIGIN`)**: `*` mengizinkan semua origin, atau batasi ke daftar origin dipisahkan koma.
- **API Key opsional (`API_KEY`)**: bila diset, melindungi endpoint API dari akses tanpa kunci.
- **Rate limiting (`RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS`)**: default `100` request per `60000` ms melalui `@fastify/rate-limit`.

## Keamanan Kredensial Google Drive

- Kredensial hanya dibaca dari environment variable, tidak pernah di-hardcode di kode sumber.
- File `.env`, `.env.*` (kecuali `.env.example`), `*.key.json`, `service-account*.json`, dan `credentials*.json` sudah dikecualikan di `.gitignore`.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Referensi REST API (`rest-reference.md`)](rest-reference.md)
- [Panduan Memulai (`../guides/getting-started.md`)](../guides/getting-started.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Panduan Pengujian (`../guides/testing.md`)](../guides/testing.md)
