# Framix

Aplikasi studio gambar, konverter media, dan YouTube downloader lokal untuk **Windows 10/11** dan **Android** dengan desain **Apple Liquid Glass** — cepat, non-destruktif, dan gratis.

Dibuat oleh **Rafa** (`IKRafa`).

---

## Fitur Utama

- **Konverter Gambar & Media**:
  - Konversi massal gambar (`PNG`, `JPG`, `WebP`, `BMP`, `TIFF`, `GIF`, `ICO`, `TGA`, `AVIF`) dengan kendali kualitas, transparansi, dan metadata.
  - Konversi video & ekstrak audio (`MP4`, `MKV`, `WebM`, `MOV`, `AVI` ↔ `MP3`, `WAV`, `AAC`, `M4A`, `FLAC`, `OGG`) dengan validasi otomatis agar berkas gambar tidak bisa dikonversi menjadi video/audio.
- **Kompresor Cerdas**: perkecil ukuran gambar dengan pratinjau perbandingan langsung (*Asli vs Terkompresi*) dan persentase penghematan aktual.
- **Pengubah Ukuran (Resizer)**: atur piksel, persentase skala, mode *Fit / Fill / Stretch*, serta preset media sosial.
- **Editor Non-Destruktif**:
  - Potong (*Crop*) dengan rasio aspek, putar (`90°/180°/270°`), balik horizontal/vertikal, kecerahan, kontras, buram, dan grayscale.
  - **Hapus Latar Belakang** lokal dengan kontrol toleransi warna & penghalusan tepi (*feathering*).
  - **Image Enhancer**: penajaman halus (*sharpen*), kejernihan lokal (*clarity* + *vibrance*), *denoise* adaptif, dan *upscale* 2× (`Lanczos3`).
- **Studio Tanda Air (Watermark)**: tanda air teks (pemilih warna visual) atau logo kustom dengan posisi preset/kustom, rotasi, opasitas, dan simpan preset.
- **YouTube Downloader**: unduh video **MP4** atau audio **MP3/M4A** langsung ke penyimpanan lokal.
- **Riwayat & Pembaruan Otomatis**: riwayat tugas lokal dan pengecekan update otomatis dari **GitHub Releases** (`IKRafa/Framix`).

---

## Unduh & Instalasi (Untuk Pengguna)

Buka halaman **[Releases](https://github.com/IKRafa/Framix/releases)** lalu unduh sesuai perangkat:

- **Windows 10/11 (64-bit)**: unduh **`Framix-Setup.exe`** lalu jalankan instalasi seperti biasa (sudah lengkap dengan semua dependensi).
  - *Catatan*: karena installer belum memakai sertifikat code-signing berbayar, Windows SmartScreen mungkin muncul pertama kali — klik **More info → Run anyway**.
- **Android (APK HP)**: unduh **`Framix-Android.apk`** dan instal di perangkat Android 8.0+. Hasil pemrosesan otomatis tersimpan ke folder **`Download/Framix`**.

---

## Build dari Source (Untuk Developer)

### Windows
Pasang **Rust** (`rustup`), **Visual Studio Build Tools (C++)**, dan **Inno Setup 6** (opsional untuk membuat installer).

- Compile & langsung jalankan `framix.exe`:
  ```bat
  Setup-dan-Jalankan.bat
  ```
- Buat 1 file installer `Framix-Setup.exe`:
  ```bat
  Buat-Installer.bat
  ```
- Jalankan tes otomatis:
  ```bat
  Setup-dan-Jalankan.bat --test
  ```

### Android (APK)
Pasang **Android SDK / NDK**, target Rust `aarch64-linux-android`, dan **Gradle**:
```bat
Build-APK.bat
```
Hasil APK akan dibuat di `aplikasi\Framix-Android.apk`.

---

## Struktur Proyek
- `source/` — Inti Rust (`engine.rs`, `jobs.rs`, `media.rs`, `api.rs`, `store.rs`, `shell.rs`, `android.rs`) dan antarmuka Web (`source/ui/`).
- `android/` — Proyek Android (JNI bridge, `MainActivity.java`, aset UI mobile).
- `Setup-dan-Jalankan.bat`, `Buat-Installer.bat`, `Build-APK.bat` — Skrip otomasi build Windows & Android.
