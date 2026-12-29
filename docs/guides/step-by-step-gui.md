# Panduan Langkah Demi Langkah Menggunakan Local Studio GUI

Panduan ini menuntun Anda dari awal sampai selesai untuk mengubah ukuran gambar secara massal (contoh: menyiapkan dataset CNN berukuran **`224x224` px**) memakai **Local Studio GUI** (`http://127.0.0.1:3000/gui/`) tanpa perlu menghafal flag terminal.

Jika Anda ingin penjelasan arsitektur teknis atau detail endpoint bridge lokal, baca juga [Panduan Local Studio GUI (`local-gui.md`)](local-gui.md).

## Tab 1: Batch Folder Lokal (`Langkah 1` sampai `Langkah 10`)

### Langkah 1: Jalankan server dan buka Local Studio GUI

Buka terminal di root folder repositori `sharp-tools`, lalu jalankan perintah sesuai sistem operasi Anda:

- **Windows PowerShell** (gunakan `npm.cmd` agar tidak terkena error `ExecutionPolicy` pada `npm.ps1`):
  ```powershell
  npm.cmd start
  ```
- **Git Bash, Linux, atau macOS**:
  ```bash
  npm start
  ```

Biarkan terminal tersebut tetap terbuka selama GUI dipakai. Setelah server aktif, buka browser dan kunjungi:

```text
http://127.0.0.1:3000/gui/
```

Tips cepat: jika Anda ingin server sekaligus mencoba membuka browser secara otomatis, jalankan `npm.cmd run gui` (Windows PowerShell) atau `npm run gui` (Git Bash/Linux/macOS). Alamat `http://127.0.0.1:3000/` juga otomatis mengarah (`302`) ke `/gui/`.

### Langkah 2: Isi Folder Input

Pada tab default **Batch Folder Lokal**, bagian **Folder Sumber & Tujuan**, isi kolom **Folder Input** dengan salah satu cara:

1. Klik tombol **`Jelajahi...`** untuk memilih folder lewat modal **Pilih Folder Lokal** (gunakan tombol **`Naik 1 Level`**, **`Daftar Drive`** khusus Windows, lalu klik **`Pilih Folder Ini`**).
2. Tempel path lengkap folder secara langsung (contoh: `C:\Users\Nama\dataset\train` atau `./assets/spoon-vs-fork`).

> **Catatan tentang folder `assets/` dan `samples/`:** menaruh dataset gambar lokal di dalam `assets/` sudah benar dan aman untuk penggunaan lokal. Folder `assets/` maupun `samples/` sudah tercantum di `.gitignore` sehingga ribuan file dataset Anda tidak akan ikut ter-commit atau ter-push ke GitHub.

### Langkah 3: Isi Folder Output

Isi kolom **Folder Output** ke folder terpisah agar dataset asli Anda tetap utuh dan tidak tertimpa. Gunakan tombol **`Jelajahi...`** atau ketik path seperti:

- `samples/output-224`
- `output/dataset-224`

Jika folder tujuan belum ada, Sharp Tools akan membuatnya otomatis saat proses berjalan. Struktur subfolder kelas di dalam folder input juga ikut dipertahankan di folder output saat opsi rekursif aktif.

### Langkah 4: Centang `Rekursif (pindai subfolder)` bila memakai subfolder kelas

Gulir ke bagian **Opsi Batch Lokal** (atau aktifkan sebelum memindai), lalu centang kotak **`Rekursif (pindai subfolder)`** jika file gambar Anda berada di dalam subfolder kelas, misalnya:

- `train/fork/gambar01.jpg`
- `train/spoon/gambar02.jpg`
- `spoon-vs-fork/spoon/img001.png`

> **Penting:** lupa mencentang **`Rekursif (pindai subfolder)`** adalah penyebab paling umum ketika tombol **`Pindai Folder`** menampilkan **`0` gambar** padahal folder Anda jelas berisi banyak foto. Bila gambar tidak berada langsung di level paling atas Folder Input, opsi ini wajib dicentang.

### Langkah 5: Klik `Pindai Folder` dan periksa hasilnya

Klik tombol **`Pindai Folder`** di bawah kolom Folder Output. Setelah selesai, lihat kartu **Hasil Pemindaian Folder** di panel sebelah kanan dan pastikan:

1. **Jumlah Gambar** sudah sesuai perkiraan (bukan `0`).
2. **Total Ukuran** masuk akal.
3. Tabel **File Relatif** dan **Ukuran** menampilkan contoh nama file gambar dari folder dan subfolder kelas Anda.

### Langkah 6: Pilih Mode Pemrosesan

Pada bagian **Mode Pemrosesan**, pilih salah satu dari 4 mode sesuai kebutuhan:

- **`resize-only`**: pilihan paling tepat untuk dataset CNN bila Anda ingin mengubah dimensi menjadi `224x224` sambil **mempertahankan format asli** (JPG tetap JPG, PNG tetap PNG). Kontrol format otomatis dinonaktifkan.
- **`resize-convert`**: gunakan bila Anda ingin mengubah dimensi sekaligus **mengonversi format** (misalnya ke `WebP` atau `AVIF` untuk menghemat ruang penyimpanan).
- **`convert-only`**: hanya mengganti format tanpa mengubah dimensi asli.
- **`optimize-only`**: hanya mengompres ulang dan menghapus metadata tanpa mengubah dimensi atau format.

### Langkah 7: Atur Resolusi & Crop (`224x224`)

Pada bagian **Resolusi & Crop**:

1. Di dropdown **Preset Resolusi**, pilih **`224x224 (224x224)`** (atau sesuai ukuran input model Anda).
2. Di dropdown **Mode Fit**, pilih sesuai kebutuhan objek pada gambar:
   - **`cover`** (`cover (isi penuh & crop)`): mengisi penuh kotak `224x224` dan memotong sisi berlebih secara proporsional. Cocok untuk input CNN standar yang membutuhkan kotak penuh tanpa border.
   - **`contain`** (`contain (muat penuh + latar)`): menjaga seluruh objek tetap terlihat tanpa terpotong, lalu mengisi ruang kosong dengan **Warna Latar (fit contain)** yang muncul tepat di bawah dropdown. Cocok bila objek tidak boleh terpotong.
   - Pilihan lain yang tersedia: `inside`, `outside`, dan `fill`.
3. Opsional: atur **Posisi Crop** (`center`, `attention`, atau `entropy`) serta centang `withoutEnlargement` bila tidak ingin memperbesar gambar kecil.

### Langkah 8: Atur Opsi Batch Lokal

Pada bagian **Opsi Batch Lokal**, sesuaikan pengaturan berikut:

1. **Concurrency**: jumlah file yang diproses bersamaan (contoh: `4`). Nilai lebih besar mempercepat batch di CPU multi-core, tetapi memakai lebih banyak memori.
2. **Kebijakan file yang sudah ada**:
   - Centang **`Lewati file yang sudah ada`** (aktif secara default) agar aman untuk **resume** jika proses sebelumnya sempat terhenti atau Anda menambah gambar baru ke dataset.
   - Centang **`Timpa file yang sudah ada`** bila Anda sengaja mengubah pengaturan (misal ganti `fit` atau `quality`) dan ingin menimpa hasil lama di Folder Output.
3. **`Dry run (simulasi tanpa menulis)`**: centang jika Anda ingin menguji pemindaian dan alur pemrosesan terlebih dahulu tanpa menulis satu file pun ke disk.
4. **Suffix Nama File** *(opsional)*: tambahkan akhiran nama file seperti `-224` bila diperlukan.

### Langkah 9: *(Opsional)* Salin perintah CLI untuk ribuan gambar

Jika dataset Anda berisi ribuan gambar atau Anda ingin mengulangi proses yang sama secara otomatis lewat script:

1. Lihat bar **Pratinjau CLI** di bagian paling atas tab **Batch Folder Lokal**. Perintah `npm start -- batch "<input>" "<output>" ...` selalu ikut berubah mengikuti isi form Anda.
2. Klik tombol **`Salin Perintah`**.
3. Tempel dan jalankan perintah tersebut di terminal. Di Windows PowerShell, ganti awalan `npm` menjadi `npm.cmd` agar tidak terkena blokir execution policy.

### Langkah 10: Klik `Proses Folder Lokal`, pantau status, dan buka hasil

1. Klik tombol biru **`Proses Folder Lokal`** di bagian bawah form.
2. Pantau popup modal status yang muncul di tengah layar:
   - Status **`processing`**: layar diredupkan dengan spinner berputar dan proses sedang berjalan (modal terkunci sampai selesai).
   - Status **`success`**: popup berubah menjadi tanda centang sukses dan **menutup otomatis setelah 1,1 detik** (1100 ms).
   - Status **`warning`** atau **`error`**: popup **tetap tampil sampai Anda menutupnya** (tombol **`Tutup`** atau tombol `Escape`) agar pesan peringatan/error tidak terlewat.
3. Periksa kartu **Ringkasan Pemrosesan Lokal** di panel kanan: pastikan angka **Sukses**, **Lewati**, **Gagal**, **Durasi**, dan path **Folder Output** sesuai harapan.
4. Klik tombol **`Buka Folder Output`** untuk langsung membuka direktori hasil di File Explorer (Windows), Finder (macOS), atau file manager (Linux).

---

## Panduan Ringkas Tab Lainnya

### Tab 2: Upload & Batch ZIP

Cocok untuk memproses cepat beberapa gambar langsung dari browser tanpa menentukan Folder Input/Output.

1. Klik tab **`Upload & Batch ZIP`**.
2. Klik area dropzone (**`Klik untuk memilih gambar atau seret ke sini`**) atau seret satu maupun banyak file gambar (`JPEG`, `PNG`, `WebP`, `AVIF`, `TIFF`, atau `GIF`).
3. Pilih **Mode Pemrosesan**, **Resolusi & Crop**, **Format & Kualitas**, serta opsi **Manipulasi Tambahan** bila perlu.
4. Klik tombol **`Proses Gambar`**.
5. Lihat hasilnya di panel kanan:
   - **1 file**: tampil perbandingan berdampingan (**Asli** vs **Hasil**), metrik format/dimensi/ukuran/hemat, dan tombol **`Unduh Hasil`**.
   - **Lebih dari 1 file**: seluruh hasil dikemas bersama `manifest.json` ke dalam `batch-result.zip` yang otomatis terunduh (tersedia juga tombol **`Unduh Ulang batch-result.zip`**).

### Tab 3: Google Drive

Cocok untuk memproses gambar langsung dari folder atau file Google Drive.

1. Klik tab **`Google Drive`**.
2. Tempel link folder, link file, atau ID Google Drive (5 format link didukung) pada kolom **URL atau ID Google Drive**.
3. Klik **`Periksa Link`** dan periksa kartu **Inspeksi Sumber** (jumlah gambar, total ukuran, dan status auth Drive).
4. Jika auth hanya read-only (misalnya mode API Key), klik tombol **`Gunakan Output ZIP`** pada banner peringatan agar hasil diunduh sebagai arsip `.zip`.
5. Pilih **Mode Pemrosesan**, **Resolusi & Crop**, **Format & Kualitas**, dan **Opsi Output Google Drive** (seperti `Target Output`, `Nama Folder Output`, `inPlace`, `Rekursif (pindai subfolder)`, `Lewati file yang sudah ada`, atau `Dry run`).
6. Klik **`Proses Google Drive`**, pantau progress bar langsung pada kartu **Progres & Ringkasan Job**, lalu klik **`Buka Folder Output`** atau **`Unduh Arsip ZIP`** saat selesai.

### Tab 4: Galeri Preset

Cocok untuk memilih kombinasi pengaturan siap pakai dalam sekali klik.

1. Klik tab **`Galeri Preset`**.
2. Telusuri kartu **Preset Pemrosesan (9 Preset)** (contoh: `thumb-224`, `resize-224-only`, `convert-webp`, `optimize-web`) atau **Preset Resolusi (8 Preset)** (contoh: `224x224`, `720p`, `1080p`, `4K`).
3. Klik **`Pakai di Batch Lokal`** untuk mengisi form **Tab 1** otomatis, atau klik **`Pakai di Upload`** untuk mengisi form **Tab 2** otomatis.
4. Sesuaikan Folder Input/Output (bila di Tab 1) atau pilih file (bila di Tab 2), lalu jalankan proses seperti biasa.

---

## Troubleshooting Cepat

| Gejala | Penyebab Umum | Solusi Cepat |
| :--- | :--- | :--- |
| **`Pindai Folder` menampilkan `0` gambar** | Gambar berada di dalam subfolder kelas (misal `train/fork/`), tetapi opsi rekursif belum dicentang; atau path folder salah/berisi ekstensi non-gambar. | Centang **`Rekursif (pindai subfolder)`**, pastikan path Folder Input benar, lalu klik **`Pindai Folder`** lagi. Pastikan format file didukung (`JPG`, `PNG`, `WebP`, `AVIF`, `TIFF`, `GIF`). |
| **Semua file masuk kolom `Lewati` (file sudah ada)** | Opsi **`Lewati file yang sudah ada`** aktif dan file dengan nama sama sudah ada di Folder Output (misal dari proses sebelumnya). | Bila ingin resume proses, perilaku ini sudah benar. Bila ingin menghasilkan ulang dengan pengaturan baru, centang **`Timpa file yang sudah ada`** atau pilih Folder Output baru yang masih kosong. |
| **Badge header menampilkan `Drive: Belum dikonfigurasi`** | File `.env` belum diisi kredensial Google Drive (Service Account, OAuth2, atau API Key). | **Ini normal untuk pemrosesan lokal.** Tab **Batch Folder Lokal** dan **Upload & Batch ZIP** tetap bekerja penuh tanpa kredensial Drive. Bila nanti ingin memakai Tab **Google Drive**, ikuti [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md). |
| **Perintah `npm` error `ExecutionPolicy` di Windows PowerShell** | Kebijakan eksekusi PowerShell memblokir skrip `npm.ps1`. | Gunakan **`npm.cmd`** dan **`npx.cmd`** (contoh: `npm.cmd start`, `npm.cmd run gui`). |
| **Tombol `Buka Folder Output` ditolak (`403`)** | Server GUI sengaja dijalankan pada alamat non-loopback (`--host` selain `127.0.0.1` / `localhost` / `::1`). | Jalankan server default (`npm.cmd start` / `npm start`) yang otomatis bind ke `127.0.0.1`, atau buka folder output secara manual. |
| **Gambar hasil terlalu terpotong atau berubah rasio** | Memakai `cover` pada gambar yang sangat lebar/tinggi, atau memakai `fill`. | Ganti **Mode Fit** ke **`contain`** dan atur **Warna Latar (fit contain)**, atau gunakan **`inside`** bila tidak membutuhkan ukuran kanvas kotak tetap. |

## Dokumen Terkait (Relevant Documents)

- [README Utama Proyek (`../../README.md`)](../../README.md)
- [Peta Dokumentasi (`../README.md`)](../README.md)
- [Panduan Memulai (`getting-started.md`)](getting-started.md)
- [Panduan Local Studio GUI (`local-gui.md`)](local-gui.md)
- [Panduan CLI (`cli-usage.md`)](cli-usage.md)
- [Panduan UI Web Klasik (`web-ui.md`)](web-ui.md)
- [Panduan Pengujian (`testing.md`)](testing.md)
- [Mode Pemrosesan & Preset (`../architecture/processing-modes.md`)](../architecture/processing-modes.md)
- [Ringkasan Google Drive (`../drive/overview.md`)](../drive/overview.md)
- [Setup Auth Google Drive (`../drive/auth-setup.md`)](../drive/auth-setup.md)
- [Referensi REST API (`../api/rest-reference.md`)](../api/rest-reference.md)
