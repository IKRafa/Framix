@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

title Framix Android - Compile Rust ^& Buat APK
set "ROOT=%~dp0"
set "SRC_DIR=%ROOT%source"
set "AND_DIR=%ROOT%android"
set "APP_DIR=%ROOT%aplikasi"

if /I "%~1"=="--check" (
    echo [OK] AND_DIR=!AND_DIR!
    echo [OK] SRC_DIR=!SRC_DIR!
    exit /b 0
)

echo ============================================================
echo   FRAMIX ANDROID - Compile Native Rust ^& Build APK
echo ============================================================
echo.

if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not exist "%ANDROID_HOME%" (
    echo [X] Android SDK tidak ditemukan di "%ANDROID_HOME%".
    pause
    exit /b 1
)

set "NDK_DIR="
for /d %%d in ("%ANDROID_HOME%\ndk\*") do set "NDK_DIR=%%d"
if not defined NDK_DIR (
    echo [X] Android NDK tidak ditemukan di "%ANDROID_HOME%\ndk".
    pause
    exit /b 1
)

set "LLVM_BIN=%NDK_DIR%\toolchains\llvm\prebuilt\windows-x86_64\bin"
if not exist "%LLVM_BIN%" (
    echo [X] Toolchain LLVM NDK tidak ditemukan di "%LLVM_BIN%".
    pause
    exit /b 1
)

set "CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=%LLVM_BIN%\aarch64-linux-android26-clang.cmd"
set "CC_aarch64_linux_android=%LLVM_BIN%\aarch64-linux-android26-clang.cmd"
set "AR_aarch64_linux_android=%LLVM_BIN%\llvm-ar.exe"

set "CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER=%LLVM_BIN%\armv7a-linux-androideabi26-clang.cmd"
set "CC_armv7_linux_androideabi=%LLVM_BIN%\armv7a-linux-androideabi26-clang.cmd"
set "AR_armv7_linux_androideabi=%LLVM_BIN%\llvm-ar.exe"

echo [*] [1/3] Menyinkronkan aset UI ^& logo ke Android...
if not exist "%AND_DIR%\app\src\main\assets\www\f" mkdir "%AND_DIR%\app\src\main\assets\www\f"
if exist "%SRC_DIR%\assets\logo.png" copy /Y "%SRC_DIR%\assets\logo.png" "%AND_DIR%\app\src\main\assets\www\logo.png" >nul
if exist "%SRC_DIR%\assets\logo.png" copy /Y "%SRC_DIR%\assets\logo.png" "%AND_DIR%\app\src\main\res\mipmap-xxxhdpi\ic_launcher.png" >nul
if exist "%SRC_DIR%\ui\dist\f\*" copy /Y "%SRC_DIR%\ui\dist\f\*" "%AND_DIR%\app\src\main\assets\www\f\" >nul

echo [*] [2/3] Meng-compile Rust untuk Android ^(arm64-v8a^)...
pushd "%SRC_DIR%"
cargo build --release --lib --target aarch64-linux-android
if errorlevel 1 (
    popd
    echo [X] Compile Rust Android gagal.
    pause
    exit /b 1
)
popd

if not exist "%AND_DIR%\app\src\main\jniLibs\arm64-v8a" mkdir "%AND_DIR%\app\src\main\jniLibs\arm64-v8a"
copy /Y "%SRC_DIR%\target\aarch64-linux-android\release\libframix.so" "%AND_DIR%\app\src\main\jniLibs\arm64-v8a\libframix.so" >nul

set "GRADLE_BIN="
where gradle >nul 2>&1 && set "GRADLE_BIN=gradle"
if not defined GRADLE_BIN (
    for /d %%a in ("%USERPROFILE%\.gradle\wrapper\dists\gradle-9.7.1-bin\*") do (
        if exist "%%a\gradle-9.7.1\bin\gradle.bat" set "GRADLE_BIN=%%a\gradle-9.7.1\bin\gradle.bat"
    )
)
if not defined GRADLE_BIN (
    for /d %%a in ("%USERPROFILE%\.gradle\wrapper\dists\gradle-9.9.2-bin\*") do (
        if exist "%%a\gradle-9.9.2\bin\gradle.bat" set "GRADLE_BIN=%%a\gradle-9.9.2\bin\gradle.bat"
    )
)
if not defined GRADLE_BIN (
    echo [X] Gradle tidak ditemukan. Buka folder android\ di Android Studio atau pasang Gradle.
    pause
    exit /b 1
)

echo [*] [3/3] Membangun APK Android via Gradle...
pushd "%AND_DIR%"
call "%GRADLE_BIN%" assembleRelease
if errorlevel 1 (
    popd
    echo [X] Build APK Gradle gagal.
    pause
    exit /b 1
)
popd

if not exist "%APP_DIR%" mkdir "%APP_DIR%"
set "APK_SRC=%AND_DIR%\app\build\outputs\apk\release\app-release.apk"
if exist "%APK_SRC%" (
    copy /Y "!APK_SRC!" "!APP_DIR!\Framix-Android.apk" >nul
    echo.
    echo [OK] APK berhasil dibuat: "!APP_DIR!\Framix-Android.apk"
    explorer /select,"!APP_DIR!\Framix-Android.apk"
) else (
    echo [!] Build selesai, periksa folder "!AND_DIR!\app\build\outputs\apk\".
)
pause
exit /b 0
