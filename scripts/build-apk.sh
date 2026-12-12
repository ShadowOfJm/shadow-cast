#!/usr/bin/env bash
# ============================================================
#  Shadow Cast - build a release APK (Linux / macOS / Git Bash)
#
#  Requirements:
#    - JDK 17              (JAVA_HOME, or auto-detected)
#    - Android SDK         (ANDROID_HOME / ANDROID_SDK_ROOT, or auto-detected)
#    - node_modules        (npm install)
#    - native project      (npx expo prebuild --platform android)
#
#  Usage:
#    scripts/build-apk.sh                 # arm64-v8a only (recommended)
#    scripts/build-apk.sh --all-abis     # all four ABIs (~103 MB)
#    scripts/build-apk.sh --prebuild     # regenerate android/ first
#    scripts/build-apk.sh --clean        # wipe gradle/cmake caches first
#
#  Machine-specific settings (GRADLE_USER_HOME, proxy, ...):
#    create scripts/build-apk.local.sh - it is sourced if present and
#    is git-ignored, so your private paths never reach the repository.
#
#  Output:
#    android/app/build/outputs/apk/release/app-release.apk
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

ABI="arm64-v8a"
DO_PREBUILD=0
DO_CLEAN=0
GRADLE_TASK="assembleRelease"

while [ $# -gt 0 ]; do
  case "$1" in
    --all-abis)  ABI="" ;;
    --prebuild)  DO_PREBUILD=1 ;;
    --clean)     DO_CLEAN=1 ;;
    --debug)     GRADLE_TASK="assembleDebug" ;;
    -h|--help)   sed -n '3,22p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "ERROR: unknown option '$1' (try --help)" >&2; exit 1 ;;
  esac
  shift
done

# --- machine-local overrides (git-ignored) --------------------------
LOCAL_FILE="$SCRIPT_DIR/build-apk.local.sh"
if [ -f "$LOCAL_FILE" ]; then
  # shellcheck disable=SC1090
  . "$LOCAL_FILE"
  echo ">> loaded $LOCAL_FILE"
fi

# --- JDK 17 ---------------------------------------------------------
# Gradle + the Android Gradle Plugin need JDK 17. A machine often has
# several JDKs installed and JAVA_HOME may point at a newer one, so
# check the version instead of trusting the variable.
java_major() {
  local jh="$1"
  # Windows env vars carry backslashes; normalize so "-x $jh/bin/java" works.
  jh="${jh//\\//}"
  [ -x "$jh/bin/java" ] || return 1
  "$jh/bin/java" -version 2>&1 | head -1 \
    | sed -E 's/.*version "([0-9]+)(\.([0-9]+))?.*/\1 \3/' \
    | awk '{ if ($1 == 1) print $2; else print $1 }'
}

find_jdk() {
  if [ -n "${JAVA_HOME:-}" ] && [ "$(java_major "$JAVA_HOME" 2>/dev/null || echo 0)" = "17" ]; then
    echo "$JAVA_HOME"; return 0
  fi
  local candidates=(
    "$HOME/.sdkman/candidates/java/current" \
    "/usr/lib/jvm/java-17-openjdk-amd64" \
    "/usr/lib/jvm/java-17-openjdk" \
    "/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home" \
    "/Applications/Android Studio.app/Contents/jbr/Contents/Home"
  )
  # Windows layouts, when running under Git Bash / MSYS
  if [ -n "${LOCALAPPDATA:-}" ]; then
    candidates+=("$LOCALAPPDATA/Programs/Android Studio/jbr")
    candidates+=("$LOCALAPPDATA/Android/Sdk")
  fi
  for c in "/c/Program Files/Java/jdk-17" "/c/Program Files/Eclipse Adoptium/jdk-17"; do
    candidates+=("$c")
  done
  for c in "${candidates[@]}"; do
    if [ -n "$c" ] && [ "$(java_major "$c" 2>/dev/null || echo 0)" = "17" ]; then
      echo "$c"; return 0
    fi
  done
  return 1
}

if ! JDK17="$(find_jdk)"; then
  echo "ERROR: JDK 17 not found." >&2
  echo "       Install a JDK 17 and either set JAVA_HOME to it or add it to" >&2
  echo "       scripts/build-apk.local.sh as JAVA_HOME=/path/to/jdk-17" >&2
  exit 1
fi
export JAVA_HOME="$JDK17"
export PATH="$JAVA_HOME/bin:$PATH"
echo ">> JDK  : $JAVA_HOME"

# --- Android SDK ----------------------------------------------------
find_sdk() {
  local c
  for c in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" \
           "$HOME/Android/Sdk" "$HOME/Library/Android/sdk" \
           "$LOCALAPPDATA/Android/Sdk" "/d/AndroidSdk"; do
    [ -n "$c" ] || continue
    c="${c//\\//}"                       # Windows env vars carry backslashes
    if [ -d "$c/platform-tools" ] || [ -d "$c/cmdline-tools" ]; then
      echo "$c"; return 0
    fi
  done
  return 1
}

if ! SDK="$(find_sdk)"; then
  echo "ERROR: Android SDK not found." >&2
  echo "       Set ANDROID_HOME, or add it to scripts/build-apk.local.sh" >&2
  exit 1
fi
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"
echo ">> SDK  : $SDK"

# --- preflight ------------------------------------------------------
if [ ! -d node_modules ]; then
  echo "ERROR: node_modules missing. Run 'npm install' first." >&2
  exit 1
fi

if [ "$DO_PREBUILD" = "1" ] || { [ ! -f android/gradlew ] && [ ! -f android/gradlew.bat ]; }; then
  echo ">> generating the native project (npx expo prebuild --platform android)"
  npx expo prebuild --platform android --no-install
fi

if [ ! -f android/gradlew ] && [ ! -f android/gradlew.bat ]; then
  echo "ERROR: android/gradlew missing." >&2
  echo "       Run 'npx expo prebuild --platform android' first." >&2
  exit 1
fi

# --- build ----------------------------------------------------------
GRADLE_ARGS=("$GRADLE_TASK" --console=plain --no-daemon)
if [ -n "$ABI" ]; then
  # One ABI keeps the APK small enough to pass around.
  # Drop this flag to build all four.
  GRADLE_ARGS+=("-PreactNativeArchitectures=$ABI")
fi

if [ "$DO_CLEAN" = "1" ]; then
  echo ">> cleaning previous build output"
  rm -rf "$REPO_ROOT/android/app/.cxx" \
         "$REPO_ROOT/android/app/build/generated" \
         "$REPO_ROOT/android/app/build/intermediates" \
         "$REPO_ROOT/android/.gradle" \
         "$REPO_ROOT/android/build"
fi

echo ">> ./gradlew ${GRADLE_ARGS[*]}"

# On Windows the wrapper is gradlew.bat (the POSIX gradlew needs a sh that
# understands the drive-letter paths Gradle passes around).  Git Bash can
# execute the .bat directly, so no cmd.exe round-trip is needed.
if [ -f "$REPO_ROOT/android/gradlew.bat" ]; then
  ( cd "$REPO_ROOT/android" && ./gradlew.bat "${GRADLE_ARGS[@]}" )
else
  ( cd "$REPO_ROOT/android" && ./gradlew "${GRADLE_ARGS[@]}" )
fi

APK="android/app/build/outputs/apk/release/app-release.apk"
if [ "$GRADLE_TASK" = "assembleDebug" ]; then
  APK="android/app/build/outputs/apk/debug/app-debug.apk"
fi

if [ ! -f "$APK" ]; then
  echo "ERROR: build reported success but $APK is missing." >&2
  exit 1
fi

echo
echo "BUILD OK"
echo "APK: $APK ($(du -h "$APK" | cut -f1))"
