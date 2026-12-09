@echo off
REM ============================================================
REM  Make the Android SDK's ninja.exe long-path aware.
REM
REM  Why: the stock ninja.exe shipped with the Android SDK is not
REM  long-path-aware. If node_modules lives in a deep folder, CMake
REM  generates object paths longer than MAX_PATH (260) and ninja
REM  fails with:
REM
REM    ninja: error: mkdir(...): No such file or directory
REM
REM  What it does: injects a <longPathAware>true</longPathAware>
REM  manifest into ninja.exe via mt.exe (Windows SDK).
REM
REM  Requirements:
REM    - Windows 10 1607+ with "Long paths enabled" turned on
REM      (HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1)
REM    - mt.exe from the Windows SDK (path below)
REM
REM  Usage:
REM    .build-verify.bat sibling: patch-sdk-ninja.bat
REM    (run from anywhere; paths are resolved relative to this script)
REM ============================================================
setlocal

set "SCRIPT_DIR=%~dp0"

REM --- locate mt.exe (Windows SDK) -------------------------------------
set "MT="
for /f "delims=" %%I in ('where mt.exe 2^>nul') do (
  if not defined MT set "MT=%%I"
)
if not defined MT (
  set "MT=C:\Program Files (x86)\Windows Kits\10\bin\10.0.22621.0\x64\mt.exe"
)
if not exist "%MT%" (
  echo ERROR: mt.exe not found. Edit the MT variable above to point at your Windows SDK.
  exit /b 1
)

REM --- locate ninja.exe (Android SDK) ----------------------------------
if "%ANDROID_HOME%"=="" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if "%ANDROID_SDK_ROOT%"=="" set "ANDROID_SDK_ROOT=%ANDROID_HOME%"

set "NJ="
for /f "delims=" %%I in ('where ninja.exe 2^>nul') do (
  if not defined NJ set "NJ=%%I"
)
if not defined NJ (
  for /d %%D in ("%ANDROID_SDK_ROOT%\cmake\*") do (
    if exist "%%~fD\bin\ninja.exe" (
      if not defined NJ set "NJ=%%~fD\bin\ninja.exe"
    )
  )
)
if not defined NJ (
  echo ERROR: ninja.exe not found under "%ANDROID_SDK_ROOT%\cmake".
  echo        Install Android SDK / CMake, or set ANDROID_HOME.
  exit /b 1
)

echo ninja : %NJ%
echo mt    : %MT%
echo.

REM --- back up the original once --------------------------------------
if not exist "%NJ%.orig" (
  copy /Y "%NJ%" "%NJ%.orig" >nul && echo "backup created: %NJ%.orig"
) else (
  echo "backup already exists: %NJ%.orig"
)

REM --- inject the manifest ---------------------------------------------
REM  NOTE: the ;#1 suffix must survive the shell. Under MSYS/Git Bash
REM  the '#' starts a comment, so run this script through cmd.exe with
REM  MSYS_NO_PATHCONV=1, or call it directly from a .bat / cmd prompt.
"%MT%" -manifest "%SCRIPT_DIR%longpath-manifest.xml" -outputresource:"%NJ%";#1
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo PATCH FAILED, mt.exe exit code %RC%
  exit /b %RC%
)

echo PATCH OK
exit /b 0
