# Gambaran Arsitektur Sharp Tools

Sharp Tools dirancang dengan prinsip **satu core engine murni** berbasis [Sharp](https://sharp.pixelplumbing.com/) dan TypeScript strict (`strict: true`, `noUncheckedIndexedAccess: true`, ESM `NodeNext`). Seluruh antarmuka (REST API, CLI, UI Web, dan Google Drive) memanggil engine yang sama sehingga perilaku mode pemrosesan, preset, validasi keamanan, dan metadata hasil selalu konsisten.

## Arsitektur 6 Modul

| Modul | Path | Tanggung Jawab Utama |
| :--- | :--- | :--- |
| **Config** | `src/config/` | Membaca `dotenv`, memvalidasi seluruh variabel environment dengan Zod, dan menyediakan objek `AppConfig` yang immutable (`deepFreeze`). |
| **Core Engine** | `src/core/` | Tipe domain (`types.ts`), preset resolusi & workflow (`presets.ts`), serta fungsi murni pemrosesan Sharp tunggal dan batch (`engine.ts`). |
| **Utils** | `src/utils/` | Hierarki error (`errors.ts`), deteksi magic bytes & sanitasi nama file (`mime.ts`), concurrency limiter `p-limit` (`concurrency.ts`), hashing kanonik & ETag (`hash.ts`), proteksi SSRF & path traversal (`security.ts`), serta logger Pino (`logger.ts`). |
| **Drive Adapter** | `src/drive/` | Parser 5 format link Drive (`parser.ts`), resolver 3 jalur auth (`auth.ts`), wrapper `googleapis` Drive v3 (`client.ts`), serta layanan inspeksi dan pemrosesan rekursif/mirror/ZIP (`service.ts`). |
| **REST API** | `src/api/` | Server Fastify, route v1 (`images`, `drive`, `jobs`), middleware CORS, rate limit, optional API Key, LRU+disk cache untuk `/transform`, manajer job async, serta Swagger UI di `/docs`. |
| **CLI** | `src/cli/` | Antarmuka Commander (`imgtool`) dengan subcommand `single`, `batch`, `drive`, `preset`, dan `serve`, lengkap dengan progress bar real-time dan ringkasan akhir. |

Selain keenam modul TypeScript di `src/`, direktori `public/` menyajikan UI Web statis (HTML, CSS, ES module JS tanpa build step terpisah) yang dilayani langsung oleh `@fastify/static` pada root `/`.

## Prinsip Pure Core Engine

1. **Bebas dari HTTP, CLI, dan Drive**: modul `src/core/` menerima `Buffer` dan `ProcessImageOptions`, lalu mengembalikan `{ buffer, metadata }` atau `BatchProcessResult`. Tidak ada akses ke `Request`, `Reply`, argumen terminal, maupun SDK Google di dalam `src/core/`.
2. **Validasi terpusat dan fail-fast**: ukuran file, mode eksplisit, magic bytes, dimensi, total piksel, rentang `quality`/`effort`, dan parameter manipulasi diverifikasi sebelum encoding dijalankan.
3. **Immutability dan determinisme**: objek `RESOLUTION_PRESETS`, `PROCESSING_PRESETS`, dan `AppConfig` dibekukan dengan `Object.freeze` agar tidak berubah selama runtime.
4. **Isolasi error per file**: kegagalan pada satu gambar rusak di `processBatch` atau `DriveImageService` dicatat sebagai item `error`/`failed` tanpa menghentikan pemrosesan file lainnya.

## Alur Data Antar Lapisan

```mermaid
flowchart LR
    CLI["CLI (imgtool / src/cli)"] --> Core["Core Engine (src/core)"]
    API["REST API (Fastify / src/api)"] --> Core
    UI["Web UI (public/)"] --> API
    API --> Drive["Drive Adapter (src/drive)"]
    CLI --> Drive
    Drive --> Core
    Core --> Utils["Utils (src/utils)"]
    Drive --> Utils
    API --> Utils
    CLI --> Config["Config (src/config)"]
    API --> Config
    Drive --> Config
    Core --> Config
```

### Ringkasan Jalur Eksekusi

1. **Upload Tunggal / Batch via API**: Fastify menerima `multipart/form-data`, memvalidasi field, memanggil `processImage` / `processBatch`, lalu mengembalikan buffer gambar (beserta header `X-Image-*`), arsip `.zip`, atau ringkasan JSON.
2. **Transformasi On-the-Fly (`/transform`)**: Fastify memverifikasi sumber lokal (`resolveSafePath`) atau URL remote (`validateRemoteUrl`), membuat cache key SHA-256 kanonik, mengecek LRU/disk cache serta header `If-None-Match` (`304`), dan hanya memanggil `processImage` saat cache miss.
3. **Pemrosesan CLI (`single` / `batch`)**: Commander membaca flag, menerapkan preset bila diminta, memproses file lokal lewat `processImage` / `processBatch` dengan concurrency terukur, dan mencetak laporan ringkas.
4. **Pemrosesan Google Drive**: Baik CLI maupun API meneruskan opsi ke `DriveImageService`, yang memvalidasi izin tulis (menolak upload balik bila mode API Key read-only), memindai file (opsional rekursif sambil mengecualikan folder output), mengunduh per file, memanggil core engine, lalu mengunggah hasil ke Drive, menulis ke direktori lokal, atau mengemas ke arsip ZIP plus `manifest.json`.

## Catatan Penamaan Folder `docs/` vs Endpoint `/docs`

- **`docs/` di root repositori**: folder dokumentasi Markdown proyek yang dibaca pengembang.
- **HTTP `GET /docs`**: halaman Swagger UI interaktif yang dihasilkan otomatis oleh `@fastify/swagger-ui` saat server berjalan.

Keduanya terpisah sepenuhnya sehingga tidak terjadi konflik path.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Mode Pemrosesan & Preset (`processing-modes.md`)](processing-modes.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
- [Cache & Keamanan API (`../api/caching-and-security.md`)](../api/caching-and-security.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Panduan Memulai (`../guides/getting-started.md`)](../guides/getting-started.md)
