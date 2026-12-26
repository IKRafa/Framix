# Framix 0.5.0

Konversi, kompres, ubah ukuran, edit, dan tanda air gambar secara lokal (Windows 10/11).

## Menjalankan
Klik dua kali `Jalankan-Framix.bat`. `WebView2Loader.dll` harus berada di folder yang sama.
Butuh Microsoft Edge WebView2 Runtime (bawaan Windows 11; di Windows 10 mungkin perlu dipasang).
Exe tidak ditandatangani, jadi SmartScreen bisa menampilkan peringatan.

## Mengganti logo
Timpa `aplikasi/logo.png` dengan logo kamu (PNG, persegi, disarankan 256×256), lalu buka ulang Framix.
Logo di sidebar dan ikon jendela ikut berubah. Ikon berkas `.exe` di Explorer tidak berubah.

## Build dari source
Pasang Rust (rustup) dan Visual Studio Build Tools (C++), lalu di folder `source`:

    cargo run --release
    cargo test

UI sudah ter-build di `ui/dist`. Setelah mengubah kelas CSS: `cd ui && npm install && npm run build`.

## Struktur
- `src/engine.rs` pemrosesan gambar dan penulisan aman
- `src/jobs.rs` antrean, jeda, batal
- `src/store.rs` pengaturan dan riwayat (`%APPDATA%\Framix`)
- `src/api.rs` perintah dari UI; `src/shell.rs` jendela Windows
- `ui/` antarmuka sesuai desain Stitch
- `tests/core.rs` tes otomatis

## Format
Masukan: PNG, JPG, WebP, BMP, TIFF, GIF, ICO, TGA. Keluaran: semua itu dan AVIF.

## Batasan
- AVIF tidak bisa dibaca sebagai masukan.
- Metadata EXIF/ICC hanya dipertahankan pada JPG dan PNG.
- GIF animasi dan TIFF multi-halaman hanya diambil frame pertama.
- ICO dibatasi 256 px, WebP 16383 px.
- Berkas sumber tidak pernah ditimpa.

## Troubleshooting
- "WebView2Loader.dll tidak ditemukan": ekstrak seluruh zip, jangan jalankan dari dalam zip.
- Jendela tidak muncul: pasang WebView2 Runtime.
- Gagal menyimpan: pilih folder hasil yang bisa ditulis.
