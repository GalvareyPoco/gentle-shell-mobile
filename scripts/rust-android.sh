#!/usr/bin/env bash
set -euo pipefail

NDK_VERSION=27.1.12297006

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-$ANDROID_HOME/ndk/$NDK_VERSION}"
export PATH="$repo/.tools/bin:$PATH"

cd "$repo"
mise exec -- rustup target add aarch64-linux-android x86_64-linux-android
command -v cargo-ndk >/dev/null || mise exec -- cargo install cargo-ndk --root .tools

cd modules/gentle-shell-mobile-relay
mise exec -- pnpm ubrn:android
