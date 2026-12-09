@echo off
REM ============================================================
REM  Move node_modules to a short path and junction it back.
REM
REM  Why: CMake generates object paths under
REM    <project>\node_modules\<pkg>\...\<Name>.cpp.o
REM  and ninja refuses any path longer than 260 characters.
REM  A deep checkout (e.g. D:\some\deep\folder\my-app) pushes
REM  those paths past the limit and the build dies with:
REM
REM    ninja: error: Stat(...): Filename longer than 260 characters
REM
REM  Fix: keep node_modules physically in a SHORT directory and
REM  junction it into the project. The path CMake then records
REM  uses the short target, so it stays under the limit.
REM
REM  Usage:
REM    scripts\link-node-modules.bat D:\nm
REM
REM  (default target: D:\nm)
REM ============================================================
setlocal

set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=D:\nm"

if not exist "%~dp0..\node_modules" (
  echo ERROR: node_modules not found. Run "npm install" first.
  exit /b 1
)

REM --- refuse to clobber an existing target ----------------------------
if exist "%TARGET%\node_modules" (
  echo ERROR: "%TARGET%\node_modules" already exists.
  echo        Pick another target directory, or remove it first.
  exit /b 1
)

REM --- move node_modules into the short target -------------------------
echo Moving node_modules to "%TARGET%" ...
mkdir "%TARGET%" >nul 2>&1
move "%~dp0..\node_modules" "%TARGET%\node_modules" >nul
if errorlevel 1 (
  echo ERROR: move failed.
  exit /b 1
)

REM --- junction it back into the project -------------------------------
echo Creating junction ...
mklink /J "%~dp0..\node_modules" "%TARGET%\node_modules"
if errorlevel 1 (
  echo ERROR: mklink failed. node_modules now lives at "%TARGET%\node_modules".
  exit /b 1
)

echo.
echo Done. node_modules is now at "%TARGET%\node_modules" (junctioned into the project).
echo The build will record short paths, so ninja's 260-character limit is satisfied.
exit /b 0
