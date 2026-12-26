@echo off
cd /d "%~dp0aplikasi"
if not exist framix.exe goto kurang
if not exist WebView2Loader.dll goto kurang
start "" framix.exe
exit /b 0
:kurang
echo File aplikasi tidak lengkap. Ekstrak SELURUH isi zip dulu, lalu jalankan lagi.
pause
exit /b 1
