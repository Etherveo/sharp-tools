# Referensi RESTful API

Backend Sharp Tools menggunakan **Fastify 5** dengan respons JSON yang konsisten, validasi input, CORS yang dapat dikonfigurasi, rate limiting, autentikasi API Key opsional, dan dokumentasi OpenAPI/Swagger otomatis.

## Swagger UI

Setelah server berjalan, dokumentasi interaktif tersedia di:

```text
http://localhost:3000/docs
```

Catatan: endpoint HTTP `/docs` untuk Swagger UI terpisah sepenuhnya dari folder Markdown `docs/` di dalam repositori.

## Autentikasi dan Format Error

Jika variabel environment `API_KEY` diisi, sertakan header API key pada endpoint yang dilindungi (misalnya `-H "x-api-key: YOUR_API_KEY"`).

Format error konsisten pada seluruh endpoint:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Penjelasan error yang jelas",
    "details": {}
  }
}
```

## Ringkasan Endpoint

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/health` | Status server, versi, uptime, dan status auth Google Drive. |
| `GET` | `/api/v1/images/presets` | Daftar preset resolusi, preset workflow, mode, format, fit, dan position. |
| `POST` | `/api/v1/images/process` | Upload satu gambar (`multipart/form-data`); output biner atau JSON. |
| `POST` | `/api/v1/images/batch` | Upload banyak gambar paralel; output `.zip` atau JSON. |
| `GET` | `/api/v1/images/transform` | Transformasi on-the-fly dari file lokal `src` atau remote `url` dengan cache + ETag. |
| `GET` | `/api/v1/drive/inspect` | Periksa link Google Drive (tipe, nama, jumlah gambar, ukuran, daftar file). |
| `POST` | `/api/v1/drive/process` | Jalankan pemrosesan Google Drive secara async (`202`) atau sinkron (`wait=true`). |
| `GET` | `/api/v1/jobs/:id` | Status, progres live, ringkasan hasil, dan error job Google Drive. |
| `GET` | `/api/v1/jobs/:id/download` | Unduh hasil `.zip` saat `outputTarget` bernilai `zip`. |
| `GET` | `/docs` | Halaman dokumentasi interaktif Swagger UI. |

## Contoh Request `curl` Lengkap

### 1. `GET /health`

```bash
curl -s http://localhost:3000/health
```

Contoh struktur respons:

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "version": "1.0.0",
    "uptime": 12.34,
    "driveAuth": {
      "mode": "none",
      "canWrite": false,
      "configured": false,
      "detail": "..."
    }
  }
}
```

### 2. `GET /api/v1/images/presets`

```bash
curl -s http://localhost:3000/api/v1/images/presets
```

Mengembalikan objek `data` berisi `resolutionPresets`, `processingPresets`, `modes`, `formats`, `fits`, dan `positions`.

### 3. `POST /api/v1/images/process`

Field `multipart/form-data`: `file` (gambar), `mode` (`resize-only`, `convert-only`, `resize-convert`, `optimize-only`), `preset`, `size`, `width`, `height`, `scale`, `fit`, `position`, `background`, `withoutEnlargement`, `format`, `quality`, `lossless`, `effort`, `grayscale`, `blur`, `sharpen`, `flip`, `flop`, `keepMetadata`, `autoRotate`, dan `responseType` (`binary` atau `json`).

**Output biner (default) beserta header `X-Image-*`:**

```bash
curl -D - -X POST http://localhost:3000/api/v1/images/process \
  -F "file=@./foto.png" \
  -F "mode=resize-convert" \
  -F "preset=224x224" \
  -F "fit=cover" \
  -F "position=center" \
  -F "format=webp" \
  -F "quality=80" \
  -F "responseType=binary" \
  -o ./hasil.webp
```

Header respons metadata gambar: `X-Image-Width`, `X-Image-Height`, `X-Image-Input-Width`, `X-Image-Input-Height`, `X-Image-Format`, `X-Image-Input-Format`, `X-Image-Original-Size`, `X-Image-Output-Size`, `X-Image-Saved-Percent`, dan `X-Image-Filename`.

**Output JSON (`responseType=json`):**

```bash
curl -s -X POST http://localhost:3000/api/v1/images/process \
  -F "file=@./foto.png" \
  -F "mode=convert-only" \
  -F "format=avif" \
  -F "quality=65" \
  -F "responseType=json"
```

### 4. `POST /api/v1/images/batch`

**Output arsip `.zip`:**

```bash
curl -X POST http://localhost:3000/api/v1/images/batch \
  -F "files=@./foto1.png" \
  -F "files=@./foto2.jpg" \
  -F "mode=resize-convert" \
  -F "width=224" \
  -F "height=224" \
  -F "fit=cover" \
  -F "format=webp" \
  -F "quality=80" \
  -F "concurrency=4" \
  -o ./batch-hasil.zip
```

**Output metadata JSON (`responseType=json`):**

```bash
curl -s -X POST http://localhost:3000/api/v1/images/batch \
  -F "files=@./foto1.png" \
  -F "files=@./foto2.jpg" \
  -F "mode=optimize-only" \
  -F "quality=82" \
  -F "responseType=json"
```

### 5. `GET /api/v1/images/transform`

**Sumber lokal (`src`, harus berada di dalam `SOURCE_DIR`):**

```bash
curl -D - "http://localhost:3000/api/v1/images/transform?src=contoh.png&mode=resize-convert&preset=720p&format=webp&quality=80" \
  -o ./transform-lokal.webp
```

**Validasi caching `ETag` (`304 Not Modified`):**

```bash
curl -i -H 'If-None-Match: "ISI_ETAG_DARI_RESPONS_SEBELUMNYA"' \
  "http://localhost:3000/api/v1/images/transform?src=contoh.png&mode=resize-convert&preset=720p&format=webp&quality=80"
```

**Sumber remote (`url`, host wajib terdaftar di `TRANSFORM_URL_ALLOWLIST`):**

```bash
curl -D - "http://localhost:3000/api/v1/images/transform?url=https%3A%2F%2Fcdn.example.com%2Ffoto.jpg&mode=resize-only&width=640&withoutEnlargement=true" \
  -o ./transform-remote.jpg
```

### 6. `GET /api/v1/drive/inspect`

```bash
curl -s "http://localhost:3000/api/v1/drive/inspect?url=https%3A%2F%2Fdrive.google.com%2Fdrive%2Ffolders%2FFOLDER_ID&recursive=true&outputFolderName=output"
```

### 7. `POST /api/v1/drive/process` dan `GET /api/v1/jobs/:id`

**Mode async (default, mengembalikan HTTP `202` berisi `jobId`):**

```bash
curl -i -X POST http://localhost:3000/api/v1/drive/process \
  -H "Content-Type: application/json" \
  -d '{
    "driveUrl": "https://drive.google.com/drive/folders/FOLDER_ID",
    "outputFolderName": "output",
    "outputTarget": "drive",
    "mode": "resize-convert",
    "preset": "720p",
    "fit": "inside",
    "format": "webp",
    "quality": 82,
    "recursive": true,
    "skipExisting": true,
    "overwrite": false,
    "dryRun": false,
    "concurrency": 4
  }'
```

Pantau progres job:

```bash
curl -s http://localhost:3000/api/v1/jobs/JOB_ID
```

**Mode sinkron (`wait=true`, cocok untuk folder kecil):**

```bash
curl -s -X POST "http://localhost:3000/api/v1/drive/process?wait=true" \
  -H "Content-Type: application/json" \
  -d '{
    "driveUrl": "https://drive.google.com/drive/folders/FOLDER_ID",
    "outputTarget": "zip",
    "mode": "convert-only",
    "format": "webp",
    "quality": 80,
    "recursive": false
  }'
```

### 8. `GET /api/v1/jobs/:id/download`

Mengunduh arsip `.zip` saat job selesai dengan `outputTarget: "zip"`:

```bash
curl -L http://localhost:3000/api/v1/jobs/JOB_ID/download -o ./hasil-drive.zip
```

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Cache & Keamanan API (`caching-and-security.md`)](caching-and-security.md)
- [Mode Pemrosesan & Preset (`../architecture/processing-modes.md`)](../architecture/processing-modes.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Panduan UI Web (`../guides/web-ui.md`)](../guides/web-ui.md)
