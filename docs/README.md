# Peta Dokumentasi Sharp Tools

Selamat datang di direktori dokumentasi `docs/` untuk **Sharp Tools**. Folder ini berisi dokumentasi teknis Markdown yang terstruktur per topik, terpisah dari Swagger UI yang disajikan oleh server HTTP pada path `/docs` (tidak ada konflik antar keduanya).

## Struktur Dokumentasi

```text
docs/
├── README.md                    # Peta dokumentasi utama (halaman ini)
├── architecture/
│   ├── overview.md              # Arsitektur modular 6 modul, pure core engine, alur data
│   └── processing-modes.md      # 4 mode eksplisit, 8 preset resolusi, 9 preset workflow, manipulasi & format
├── guides/
│   ├── getting-started.md       # Instalasi, .env, catatan Windows npm.cmd/npx.cmd, script package.json
│   ├── local-gui.md             # Panduan Local Studio GUI (/gui/), launcher terpadu, bridge lokal, 4 tab
│   ├── step-by-step-gui.md      # Tutorial langkah demi langkah GUI (Langkah 1-10) untuk resize dataset lokal
│   ├── cli-usage.md             # Panduan lengkap CLI imgtool (single, batch, drive, preset, serve, semua flag)
│   ├── web-ui.md                # Panduan UI Web klasik di /index.html dan spesifikasi UX popup status
│   └── testing.md               # Cara menjalankan test, cakupan test, mock Drive, batasan jujur uji live Drive
├── api/
│   ├── rest-reference.md        # Referensi seluruh endpoint Fastify, contoh curl lengkap, Swagger /docs
│   └── caching-and-security.md  # LRU+disk cache, ETag/304, SSRF allowlist, path traversal, magic bytes, API key
└── drive/
    ├── overview.md              # 5 format link Drive, strategi output, rekursif & eksklusi folder output
    └── auth-setup.md            # Panduan 3 jalur auth Drive (Service Account, OAuth2, API Key) & batasannya
```

## Tautan Cepat Berdasarkan Kebutuhan

| Kebutuhan Anda | Dokumen Tujuan |
| :--- | :--- |
| Baru pertama kali memasang proyek | [Panduan Memulai (`guides/getting-started.md`)](guides/getting-started.md) |
| Memahami arsitektur modul dan alur data | [Gambaran Arsitektur (`architecture/overview.md`)](architecture/overview.md) |
| Melihat 4 mode, 8 preset resolusi, 9 preset workflow | [Mode Pemrosesan & Preset (`architecture/processing-modes.md`)](architecture/processing-modes.md) |
| Menjalankan Local Studio GUI (4 tab, folder browser, bridge lokal) | [Panduan Local Studio GUI (`guides/local-gui.md`)](guides/local-gui.md) |
| Tutorial langkah demi langkah GUI untuk dataset lokal (misal `224x224`) | [Panduan Langkah Demi Langkah GUI (`guides/step-by-step-gui.md`)](guides/step-by-step-gui.md) |
| Menjalankan perintah terminal / batch script | [Panduan CLI (`guides/cli-usage.md`)](guides/cli-usage.md) |
| Mengintegrasikan backend lewat REST API dan `curl` | [Referensi REST API (`api/rest-reference.md`)](api/rest-reference.md) |
| Memeriksa cache ETag, SSRF, magic bytes, dan API key | [Cache & Keamanan API (`api/caching-and-security.md`)](api/caching-and-security.md) |
| Memahami format link dan strategi output Google Drive | [Ringkasan Google Drive (`drive/overview.md`)](drive/overview.md) |
| Menyiapkan Service Account, OAuth2, atau API Key | [Setup Auth Google Drive (`drive/auth-setup.md`)](drive/auth-setup.md) |
| Menggunakan UI Web klasik di `/index.html` dan aturan popup status | [Panduan UI Web (`guides/web-ui.md`)](guides/web-ui.md) |
| Menjalankan pengujian otomatis dan cek batasan mock | [Panduan Pengujian (`guides/testing.md`)](guides/testing.md) |

## Dokumen Terkait (Relevant Documents)

- [README Utama Proyek (`../README.md`)](../README.md)
- [Gambaran Arsitektur (`architecture/overview.md`)](architecture/overview.md)
- [Mode Pemrosesan & Preset (`architecture/processing-modes.md`)](architecture/processing-modes.md)
- [Panduan Memulai (`guides/getting-started.md`)](guides/getting-started.md)
- [Panduan Local Studio GUI (`guides/local-gui.md`)](guides/local-gui.md)
- [Panduan Langkah Demi Langkah GUI (`guides/step-by-step-gui.md`)](guides/step-by-step-gui.md)
- [Panduan CLI (`guides/cli-usage.md`)](guides/cli-usage.md)
- [Panduan UI Web (`guides/web-ui.md`)](guides/web-ui.md)
- [Panduan Pengujian (`guides/testing.md`)](guides/testing.md)
- [Referensi REST API (`api/rest-reference.md`)](api/rest-reference.md)
- [Cache & Keamanan API (`api/caching-and-security.md`)](api/caching-and-security.md)
- [Ringkasan Google Drive (`drive/overview.md`)](drive/overview.md)
- [Setup Auth Google Drive (`drive/auth-setup.md`)](drive/auth-setup.md)
