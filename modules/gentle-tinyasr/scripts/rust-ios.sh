#!/usr/bin/env bash
set -euo pipefail

export IPHONEOS_DEPLOYMENT_TARGET=16.4

module="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
built="$module/rust/target"
framework="$module/ios/GentleTinyasrFramework.xcframework"
library=libgentle_tinyasr.a

exports="$(grep -oE 'gentle_tinyasr_[a-z]+\(' "$module/ios/gentle_tinyasr.h" | tr -d '(' | sed 's/^/_/' | sort)"

isolate() {
  local rust_target=$1 clang_target=$2 sdk=$3
  local folder="$built/$rust_target/isolated"
  mkdir -p "$folder"
  printf '%s\n' "$exports" > "$folder/exports"
  local undefined=()
  while read -r symbol; do undefined+=("-Wl,-u,$symbol"); done < "$folder/exports"
  xcrun --sdk "$sdk" clang -target "$clang_target" -r -nostdlib \
    "${undefined[@]}" "-Wl,-exported_symbols_list,$folder/exports" \
    "$built/$rust_target/release/$library" -o "$folder/gentle_tinyasr.o"
  xcrun --sdk "$sdk" libtool -static -o "$folder/$library" "$folder/gentle_tinyasr.o"
  local visible
  visible="$(xcrun nm --no-llvm-bc -gjU "$folder/gentle_tinyasr.o" | sort)"
  if [ "$visible" != "$exports" ]; then
    printf 'The library for %s must export only its own functions, but it exports:\n%s\n' "$rust_target" "$visible" >&2
    exit 1
  fi
}

cd "$module/rust"
mise exec -- rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
mise exec -- cargo build --release --locked --lib \
  --target aarch64-apple-ios --target aarch64-apple-ios-sim --target x86_64-apple-ios

isolate aarch64-apple-ios "arm64-apple-ios$IPHONEOS_DEPLOYMENT_TARGET" iphoneos
isolate aarch64-apple-ios-sim "arm64-apple-ios$IPHONEOS_DEPLOYMENT_TARGET-simulator" iphonesimulator
isolate x86_64-apple-ios "x86_64-apple-ios$IPHONEOS_DEPLOYMENT_TARGET-simulator" iphonesimulator

mkdir -p "$built/simulator"
xcrun lipo -create "$built/aarch64-apple-ios-sim/isolated/$library" "$built/x86_64-apple-ios/isolated/$library" \
  -output "$built/simulator/$library"

rm -rf "$framework"
xcodebuild -create-xcframework \
  -library "$built/aarch64-apple-ios/isolated/$library" \
  -library "$built/simulator/$library" \
  -output "$framework"
