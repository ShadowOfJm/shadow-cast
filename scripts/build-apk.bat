@echo off
REM ============================================================
REM  Shadow Cast - build a release APK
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
REM    build-apk.bat
REM
REM  Output:
REM    android\app\build\outputs\apk\release\app-release.apk
REM ============================================================
setlocal

if "%JAVA_HOME%"=="" (
  echo ERROR: JAVA_HOME is not set. Point it at a JDK 17 install.
  exit /b 1
)
if "%ANDROID_HOME%"=="" (
  echo ERROR: ANDROID_HOME is not set. Point it at your Android SDK.
  exit /b 1
)
if not exist "node_modules" (
  echo ERROR: node_modules missing. Run "npm install" first.
  exit /b 1
)
if not exist "android\gradlew.bat" (
  echo ERROR: android\gradlew.bat missing.
  echo        Run "npx expo prebuild --platform android" first.
  exit /b 1
)

set "PATH=%JAVA_HOME%\bin;%PATH%"
cd /d "%~dp0"

REM  arm64-v8a only - keeps the APK small enough to pass around.
REM  Drop the flag (or change it) to build all four ABIs.
set "ABI=arm64-v8a"

cd /d "%~dp0android"
gradlew.bat assembleRelease --no-daemon -PreactNativeArchitectures=%ABI%
set "RC=%ERRORLEVEL%"
cd /d "%~dp0"

if not "%RC%"=="0" (
  echo.
  echo BUILD FAILED with exit code %RC%
  exit /b %RC%
)

echo.
echo BUILD OK
echo APK: android\app\build\outputs\apk\release\app-release.apk
exit /b 0
