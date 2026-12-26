@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

title Framix - Buat 1 File Installer EXE
set "ROOT=%~dp0"

if /I "%~1"=="--check" (
    echo [OK] ROOT=!ROOT!
    exit /b 0
)

if not exist "%ROOT%aplikasi\framix.exe" (
    echo [X] aplikasi\framix.exe belum ada. Jalankan Setup-dan-Jalankan.bat dulu.
    pause
    exit /b 1
)
if not exist "%ROOT%aplikasi\WebView2Loader.dll" (
    echo [X] aplikasi\WebView2Loader.dll tidak ditemukan.
    pause
    exit /b 1
)

if not exist "%ROOT%aplikasi\ffmpeg.exe" (
    for /f "delims=" %%f in ('where ffmpeg.exe 2^>nul') do if not exist "%ROOT%aplikasi\ffmpeg.exe" copy /Y "%%f" "%ROOT%aplikasi\ffmpeg.exe" >nul
)
if not exist "%ROOT%aplikasi\yt-dlp.exe" (
    for /f "delims=" %%y in ('where yt-dlp.exe 2^>nul') do if not exist "%ROOT%aplikasi\yt-dlp.exe" copy /Y "%%y" "%ROOT%aplikasi\yt-dlp.exe" >nul
)

set "PF86=%ProgramFiles(x86)%"
set "ISCC="
where iscc >nul 2>&1 && set "ISCC=iscc"
if not defined ISCC if exist "%PF86%\Inno Setup 6\ISCC.exe" set "ISCC=%PF86%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"

if not defined ISCC (
    echo [!] Inno Setup 6 belum terpasang.
    where winget >nul 2>&1
    if errorlevel 1 (
        echo [X] Pasang Inno Setup 6 dari: https://jrsoftware.org/isdl.php
        pause
        exit /b 1
    )
    echo [*] Memasang Inno Setup 6 via winget...
    winget install --id JRSoftware.InnoSetup -e --source winget
    if exist "%PF86%\Inno Setup 6\ISCC.exe" set "ISCC=%PF86%\Inno Setup 6\ISCC.exe"
    if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
)

if not defined ISCC (
    echo [X] ISCC.exe masih belum ditemukan. Tutup dan jalankan ulang file ini.
    pause
    exit /b 1
)

echo [*] Membangun Framix-Setup.exe...
"%ISCC%" "%ROOT%Framix-Setup.iss"
if errorlevel 1 (
    echo [X] Gagal membuat Framix-Setup.exe.
    pause
    exit /b 1
)

echo.
echo [OK] Berhasil! File siap sebar: "%ROOT%Framix-Setup.exe"
explorer /select,"%ROOT%Framix-Setup.exe"
pause
exit /b 0
