#!/usr/bin/env bash
set -euo pipefail

ABIS=arm64-v8a,x86_64

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

cd "$repo"
pnpm install
scripts/rust-android.sh
CI=1 npx expo prebuild --platform android --no-install
(cd android && mise exec -- ./gradlew assembleDebug -PreactNativeArchitectures="$ABIS")
echo "APK: $repo/android/app/build/outputs/apk/debug/app-debug.apk"
