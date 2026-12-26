@echo off
chcp 65001 >nul
setlocal EnableExtensions

title Framix - Compile, Buat EXE, dan Jalankan
set "ROOT=%~dp0"
set "APP_DIR=%ROOT%aplikasi"
set "SRC_DIR=%ROOT%source"
set "UI_DIR=%SRC_DIR%\ui"

if /I "%~1"=="--test" goto :run_tests
if /I "%~1"=="--check" goto :check_only

echo ============================================================
echo   FRAMIX - Auto Compile, Buat EXE ^& Jalankan
echo ============================================================
echo.

:check_rust
where cargo >nul 2>&1
if not errorlevel 1 goto :check_msvc
echo [!] Rust / Cargo belum terpasang.
where winget >nul 2>&1
if errorlevel 1 (
    echo [X] winget tidak tersedia. Pasang Rust secara manual dari: https://rustup.rs/
    pause
    exit /b 1
)
echo [*] Memasang Rust ^(rustup^) via winget...
winget install --id Rustlang.Rustup -e --source winget
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>&1
if errorlevel 1 (
    echo [!] Rust baru saja dipasang. Tutup dan jalankan ulang file .bat ini agar PATH aktif.
    pause
    exit /b 1
)

:check_msvc
set "HAS_MSVC=0"
where cl.exe >nul 2>&1
if not errorlevel 1 set "HAS_MSVC=1"
if exist "%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" (
    for /f "usebackq delims=" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2^>nul`) do (
        if not "%%i"=="" set "HAS_MSVC=1"
    )
)
if "%HAS_MSVC%"=="1" goto :check_webview2
echo [!] Visual Studio C++ Build Tools belum terdeteksi.
where winget >nul 2>&1
if errorlevel 1 (
    echo [X] Pasang Visual Studio Build Tools ^(C++^) dari: https://visualstudio.microsoft.com/visual-cpp-build-tools/
    pause
    exit /b 1
)
echo [*] Memasang Visual Studio 2022 Build Tools ^(C++^) via winget...
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --source winget --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"

:check_webview2
set "HAS_WV2=0"
reg query "HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>&1
if not errorlevel 1 set "HAS_WV2=1"
reg query "HKCU\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv >nul 2>&1
if not errorlevel 1 set "HAS_WV2=1"
if "%HAS_WV2%"=="1" goto :check_media_tools
echo [!] Microsoft Edge WebView2 Runtime belum terdeteksi.
where winget >nul 2>&1
if not errorlevel 1 (
    echo [*] Memasang WebView2 Runtime via winget...
    winget install --id Microsoft.EdgeWebView2Runtime -e --source winget
)

:check_media_tools
where ffmpeg >nul 2>&1
if errorlevel 1 if not exist "%APP_DIR%\ffmpeg.exe" (
    where winget >nul 2>&1
    if not errorlevel 1 (
        echo [*] Memasang ffmpeg ^(untuk konversi video/audio^)...
        winget install --id Gyan.FFmpeg -e --source winget
    )
)
where yt-dlp >nul 2>&1
if errorlevel 1 if not exist "%APP_DIR%\yt-dlp.exe" (
    where winget >nul 2>&1
    if not errorlevel 1 (
        echo [*] Memasang yt-dlp ^(untuk YouTube Downloader^)...
        winget install --id yt-dlp.yt-dlp -e --source winget
    )
)

:build_rust
if /I "%~1"=="--build-ui" (
    where npm >nul 2>&1
    if not errorlevel 1 (
        echo [1/3] Build UI ^(npm install ^& npm run build^)...
        pushd "%UI_DIR%"
        call npm install && call npm run build
        popd
    )
)

echo [*] Meng-compile Framix ^(cargo build --release^)...
pushd "%SRC_DIR%"
cargo build --release
if errorlevel 1 (
    popd
    echo.
    echo [X] Compile gagal. Pastikan Rust, koneksi internet ^(saat unduh crate pertama kali^), dan VS C++ Build Tools tersedia.
    pause
    exit /b 1
)
popd

echo [*] Membuat / memperbarui folder aplikasi ^& framix.exe...
if not exist "%APP_DIR%" mkdir "%APP_DIR%"
copy /Y "%SRC_DIR%\target\release\framix.exe" "%APP_DIR%\framix.exe" >nul
if exist "%SRC_DIR%\target\release\WebView2Loader.dll" copy /Y "%SRC_DIR%\target\release\WebView2Loader.dll" "%APP_DIR%\WebView2Loader.dll" >nul
if exist "%SRC_DIR%\assets\logo.png" copy /Y "%SRC_DIR%\assets\logo.png" "%APP_DIR%\logo.png" >nul
if exist "%SRC_DIR%\assets\OFL.txt" copy /Y "%SRC_DIR%\assets\OFL.txt" "%APP_DIR%\OFL-font.txt" >nul

if not exist "%APP_DIR%\framix.exe" (
    echo [X] framix.exe gagal dibuat di "%APP_DIR%".
    pause
    exit /b 1
)

echo [OK] Compile selesai. Menjalankan Framix...
pushd "%APP_DIR%"
start "" "%APP_DIR%\framix.exe"
popd
exit /b 0

:check_only
echo [OK] ROOT=%ROOT%
echo [OK] APP_DIR=%APP_DIR%
echo [OK] SRC_DIR=%SRC_DIR%
exit /b 0

:run_tests
pushd "%SRC_DIR%"
cargo test
set "RC=%ERRORLEVEL%"
popd
exit /b %RC%
