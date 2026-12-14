#!/usr/bin/env bash
# ============================================================
#  Shadow Cast - build a release APK (Linux / macOS / Git Bash)
#
#  Requirements:
#    - JDK 17 or newer    (JAVA_HOME, or auto-detected)
#    - Android SDK         (ANDROID_HOME / ANDROID_SDK_ROOT, or auto-detected)
#    - node_modules        (npm install)
#
#  Usage:
#    scripts/build-apk.sh                 # arm64-v8a only (recommended)
#    scripts/build-apk.sh --all-abis     # all four ABIs (~103 MB)
#    scripts/build-apk.sh --abis x86_64  # explicit ABI list (comma separated)
#    scripts/build-apk.sh --no-prebuild  # reuse the existing android/ tree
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
DO_PREBUILD=1
DO_CLEAN=0
DO_FRESH=0
GRADLE_TASK="assembleRelease"

while [ $# -gt 0 ]; do
  case "$1" in
    --all-abis)  ABI="" ;;
    --abis)      shift; ABI="${1:-}" ;;
    --no-prebuild) DO_PREBUILD=0 ;;
    --prebuild)  DO_PREBUILD=1 ;;
    --fresh)     DO_FRESH=1 ;;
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

# --- JDK 17 or newer -------------------------------------------------
# Gradle + the Android Gradle Plugin need JDK 17. Newer JDKs (21, 25, ...)
# work too, and a machine often has several JDKs installed while JAVA_HOME
# points at an unrelated one - so check the version instead of trusting the
# variable.
java_major() {
  local jh="$1"
  # Windows env vars carry backslashes; normalize so "-x $jh/bin/java" works.
  jh="${jh//\\//}"
  [ -x "$jh/bin/java" ] || return 1
  "$jh/bin/java" -version 2>&1 | head -1 \
    | sed -E 's/.*version "([0-9]+)(\.([0-9]+))?.*/\1 \3/' \
    | awk '{ if ($1 == 1) print $2; else print $1 }'
}

# JDK 17 is the floor; anything newer is accepted.
jdk_ok() {
  local major
  major="$(java_major "$1" 2>/dev/null || echo 0)"
  [ "$major" -ge 17 ] 2>/dev/null
}

find_jdk() {
  if [ -n "${JAVA_HOME:-}" ] && jdk_ok "$JAVA_HOME"; then
    echo "$JAVA_HOME"; return 0
  fi
  local candidates=(
    "$HOME/.sdkman/candidates/java/current"
    "/usr/lib/jvm/java-17-openjdk-amd64"
    "/usr/lib/jvm/java-17-openjdk"
    "/usr/lib/jvm/java-21-openjdk-amd64"
    "/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home"
    "/Applications/Android Studio.app/Contents/jbr/Contents/Home"
  )
  # Windows layouts, when running under Git Bash / MSYS
  if [ -n "${LOCALAPPDATA:-}" ]; then
    candidates+=("$LOCALAPPDATA/Programs/Android Studio/jbr")
    candidates+=("$LOCALAPPDATA/Android/Sdk")
  fi
  for c in "/c/Program Files/Java/jdk-17" "/c/Program Files/Eclipse Adoptium/jdk-17" \
           "/d/JAVA/JDK17" "/d/JAVA/JDK21" "/d/JAVA/JDK25"; do
    candidates+=("$c")
  done
  for c in "${candidates[@]}"; do
    if [ -n "$c" ] && jdk_ok "$c"; then
      echo "$c"; return 0
    fi
  done
  return 1
}

if ! JDK_HOME="$(find_jdk)"; then
  echo "ERROR: no JDK 17+ found." >&2
  echo "       Install a JDK 17 or newer and either set JAVA_HOME to it or add" >&2
  echo "       it to scripts/build-apk.local.sh as JAVA_HOME=/path/to/jdk-17" >&2
  exit 1
fi
export JAVA_HOME="$JDK_HOME"
export PATH="$JAVA_HOME/bin:$PATH"
echo ">> JDK  : $JAVA_HOME ($(java_major "$JAVA_HOME"))"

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

# --- native project -------------------------------------------------
# The native project is regenerated by default: android/ is git-ignored and
# every prebuild re-derives it from app.json + the expo template. Skipping it
# means building whatever happens to be lying around - including a stale
# versionCode, which Android rejects with INSTALL_FAILED_VERSION_DOWNGRADE.
if [ "$DO_PREBUILD" = "1" ]; then
  echo ">> generating the native project (npx expo prebuild --platform android)"
  # --fresh wipes android/ first. Without it expo keeps the existing tree
  # and only patches it, so files the template no longer produces linger.
  if [ "$DO_FRESH" = "1" ]; then
    echo ">> --fresh: removing the existing android/ tree first"
    rm -rf "$REPO_ROOT/android"
  fi
  npx expo prebuild --platform android --no-install
else
  echo ">> --no-prebuild: reusing the existing android/ tree"
fi

if [ ! -f android/gradlew ] && [ ! -f android/gradlew.bat ]; then
  echo "ERROR: android/gradlew missing." >&2
  echo "       Run 'npx expo prebuild --platform android' first." >&2
  exit 1
fi

# --- signing --------------------------------------------------------
# The release variant is signed with the certificate that is committed under
# signing/ - the same one every released APK uses. Without this the release
# build would fall back to whatever key happens to be in the generated tree,
# and users could no longer upgrade in place.
echo ">> binding the committed release certificate (scripts/apply-release-signing.js)"
node scripts/apply-release-signing.js

# --- version guard --------------------------------------------------
# app.json is the single source of truth; the generated build.gradle has to
# agree with it or the APK carries the wrong versionCode.
node scripts/check-version.js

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
