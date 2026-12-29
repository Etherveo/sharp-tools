# Panduan Setup Auth Google Drive (3 Jalur)

Sharp Tools mendukung **3 jalur autentikasi resmi Google Drive** melalui library `googleapis`. Seluruh kredensial wajib disimpan di environment variable dan tidak pernah di-hardcode.

Pada `GOOGLE_DRIVE_AUTH_MODE=auto`, urutan prioritas deteksi adalah:

1. `service-account`
2. `oauth`
3. `api-key`
4. `none`

Jika Anda menetapkan mode eksplisit (`service-account`, `oauth`, atau `api-key`) namun variabel environment wajibnya belum diisi, aplikasi melempar `DriveAuthError` dengan penjelasan variabel mana yang kurang.

## Tabel Perbandingan 3 Jalur Auth

| Jalur Auth | Baca Folder Privat | Baca Folder Publik | Tulis / Upload Balik ke Drive | Cocok Untuk |
| :--- | :--- | :--- | :--- | :--- |
| **1. Service Account** | Ya (jika folder di-share) | Ya | Ya (role **Editor**) | Server, CI/CD, script otomasi tanpa login browser |
| **2. OAuth2** | Ya (Drive akun sendiri) | Ya | Ya | Penggunaan pribadi pada Drive akun Google milik sendiri |
| **3. API Key** | Tidak | Ya | **Tidak (read-only)** | Inspeksi/unduh cepat folder publik ke lokal atau ZIP |

## Jalur 1: Service Account (Baca dan Tulis)

Direkomendasikan untuk server backend, Docker, CI/CD, dan pemrosesan otomatis.

1. Buka [Google Cloud Console](https://console.cloud.google.com/), lalu buat project baru atau pilih project yang sudah ada.
2. Masuk ke **APIs & Services > Library**, cari **Google Drive API**, lalu klik **Enable**.
3. Masuk ke **IAM & Admin > Service Accounts**, klik **Create Service Account**, isi nama (misalnya `sharp-tools-bot`), lalu selesaikan pembuatan.
4. Klik service account tersebut, buka tab **Keys**, pilih **Add Key > Create new key > JSON**, lalu unduh file JSON key.
5. Simpan file key di lokasi aman (contoh `./credentials/service-account.json`). Pola file berikut sudah terdaftar di `.gitignore`:
   - `*.key.json`
   - `service-account*.json`
   - `credentials*.json`
6. Atur variabel pada `.env`:

```env
GOOGLE_DRIVE_AUTH_MODE=service-account
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=./credentials/service-account.json
```

   Alternatif bila tidak ingin menyimpan file key di disk (misalnya pada platform cloud/secret manager), tempel isi JSON key dalam satu baris ke:

```env
GOOGLE_DRIVE_AUTH_MODE=service-account
GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"..."}
```

7. Buka folder Google Drive sumber di browser, klik **Share**, tempel alamat email service account (berakhiran `...@...iam.gserviceaccount.com`), lalu berikan role **Editor**. Tanpa role Editor, aplikasi tidak dapat membuat subfolder output maupun mengunggah hasil balik ke Drive.

Scope yang digunakan: `https://www.googleapis.com/auth/drive`.

## Jalur 2: OAuth2 (Baca dan Tulis di Drive Milik Sendiri)

Cocok bila Anda ingin memproses file langsung di Google Drive pribadi tanpa perlu membagikan setiap folder ke email service account.

1. Buka Google Cloud Console dan pastikan **Google Drive API** sudah aktif.
2. Atur **OAuth consent screen** (External atau Internal). Bila status masih *Testing*, tambahkan alamat Gmail Anda ke daftar **Test users**.
3. Buka **APIs & Services > Credentials > Create Credentials > OAuth client ID**, pilih tipe **Web application**.
4. Tambahkan Authorized redirect URI (default: `http://localhost:3000/oauth2callback`).
5. Salin **Client ID** dan **Client Secret**.
6. Lakukan otorisasi untuk memperoleh **refresh token** dengan scope `https://www.googleapis.com/auth/drive` (parameter `access_type=offline` dan `prompt=consent`), misalnya melalui Google OAuth 2.0 Playground menggunakan OAuth credentials Anda sendiri.
7. Isi variabel berikut di `.env`:

```env
GOOGLE_DRIVE_AUTH_MODE=oauth
GOOGLE_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_OAUTH_CLIENT_SECRET=your-client-secret
GOOGLE_OAUTH_REDIRECT_URI=http://localhost:3000/oauth2callback
GOOGLE_OAUTH_REFRESH_TOKEN=your-refresh-token
```

## Jalur 3: API Key (Hanya Baca / Read-Only)

> **Batasan jujur yang wajib diketahui:**
> - API Key **hanya bisa membaca** file dan folder Google Drive yang dibagikan secara publik (**Anyone with the link**).
> - API Key **tidak bisa mengakses folder privat** dan **tidak bisa membuat folder atau mengunggah hasil balik ke Google Drive**.
> - Bila Anda tetap meminta upload balik ke Drive (`outputTarget: "drive"`) saat menggunakan API Key, Sharp Tools **tidak gagal diam-diam**: aplikasi langsung mengembalikan error eksplisit **`DRIVE_READ_ONLY` (HTTP `403`)** beserta alasannya.
> - Gunakan output **lokal** (`--local-output` di CLI) atau arsip **ZIP** (`--zip-output` di CLI, `outputTarget: "zip"` di API/UI) sebagai alternatif. Untuk upload balik ke Drive, gunakan **Jalur 1 (Service Account)** atau **Jalur 2 (OAuth2)**.

Langkah konfigurasi:

1. Buka Google Cloud Console dan aktifkan **Google Drive API**.
2. Masuk ke **APIs & Services > Credentials > Create Credentials > API key**.
3. Disarankan untuk membatasi (restrict) API key hanya pada **Google Drive API**.
4. Isi variabel berikut di `.env`:

```env
GOOGLE_DRIVE_AUTH_MODE=api-key
GOOGLE_DRIVE_API_KEY=your-google-api-key
```

5. Pastikan folder Google Drive target berstatus berbagi **Anyone with the link (Viewer)**.

## Memeriksa Status Auth Aktif

Setelah server berjalan, panggil `GET /health`:

```bash
curl -s http://localhost:3000/health
```

Bagian `data.driveAuth` akan menampilkan `mode`, `canWrite`, `configured`, dan `detail`.

## Dokumen Terkait (Relevant Documents)

- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Ringkasan Google Drive (`overview.md`)](overview.md)
- [Panduan Memulai (`../guides/getting-started.md`)](../guides/getting-started.md)
- [Panduan CLI (`../guides/cli-usage.md`)](../guides/cli-usage.md)
- [Panduan UI Web (`../guides/web-ui.md`)](../guides/web-ui.md)
- [Panduan Pengujian (`../guides/testing.md`)](../guides/testing.md)
