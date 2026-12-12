@echo off
REM ============================================================
REM  Shadow Cast - build a release APK (Windows)
REM
REM  Requirements:
REM    - JDK 17        (JAVA_HOME)
REM    - Android SDK with CMake + NDK  (ANDROID_HOME)
REM    - node_modules installed        (npm install)
REM    - native project generated      (npx expo prebuild --platform android)
REM
REM  Usage:
REM    set JAVA_HOME=C:\Program Files\Java\jdk-17
REM    set ANDROID_HOME=C:\Users\<you>\AppData\Local\Android\Sdk
REM    scripts\build-apk.bat
REM
REM  Machine-specific settings (GRADLE_USER_HOME, proxy, ...):
REM    create scripts\build-apk.local.bat - it is called if present and
REM    is git-ignored, so your private paths never reach the repository.
REM
REM  Output:
REM    android\app\build\outputs\apk\release\app-release.apk
REM ============================================================
setlocal

set "REPO_ROOT=%~dp0.."
set "LOCAL_FILE=%~dp0build-apk.local.bat"

REM --- machine-local overrides (git-ignored) ------------------------
if exist "%LOCAL_FILE%" (
  call "%LOCAL_FILE%"
  echo Loaded %LOCAL_FILE%
)

if "%JAVA_HOME%"=="" (
  echo ERROR: JAVA_HOME is not set. Point it at a JDK 17 install.
  exit /b 1
)
if "%ANDROID_HOME%"=="" (
  echo ERROR: ANDROID_HOME is not set. Point it at your Android SDK.
  exit /b 1
)
if not exist "%REPO_ROOT%\node_modules" (
  echo ERROR: node_modules missing. Run "npm install" first.
  exit /b 1
)
if not exist "%REPO_ROOT%\android\gradlew.bat" (
  echo ERROR: android\gradlew.bat missing.
  echo        Run "npx expo prebuild --platform android" first.
  exit /b 1
)

set "PATH=%JAVA_HOME%\bin;%PATH%"
cd /d "%REPO_ROOT%"

REM  arm64-v8a only - keeps the APK small enough to pass around.
REM  Drop the flag (or change it) to build all four ABIs.
set "ABI=arm64-v8a"

cd /d "%REPO_ROOT%\android"
REM  "call" is required: without it gradlew.bat replaces this script's
REM  context and the lines below never run.
call gradlew.bat assembleRelease --console=plain --no-daemon -PreactNativeArchitectures=%ABI%
set "RC=%ERRORLEVEL%"
cd /d "%REPO_ROOT%"

if not "%RC%"=="0" (
  echo.
  echo BUILD FAILED with exit code %RC%
  exit /b %RC%
)

if not exist "%REPO_ROOT%\android\app\build\outputs\apk\release\app-release.apk" (
  echo.
  echo ERROR: build reported success but app-release.apk is missing.
  exit /b 1
)

echo.
echo BUILD OK
echo APK: android\app\build\outputs\apk\release\app-release.apk
exit /b 0
