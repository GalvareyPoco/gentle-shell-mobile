#!/usr/bin/env bash
set -euo pipefail

export IPHONEOS_DEPLOYMENT_TARGET=16.4

module="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
built="$module/rust/target"
name=GentleTinyasrFramework
output="$module/ios/$name.xcframework"

exports="$(grep -oE 'gentle_tinyasr_[a-z]+\(' "$module/ios/gentle_tinyasr.h" | tr -d '(' | sed 's/^/_/' | sort)"

build() {
  mise exec -- cargo rustc --release --locked --lib --crate-type cdylib --target "$1" -- \
    -C "link-arg=-Wl,-install_name,@rpath/$name.framework/$name"
}

package() {
  local platform=$1 framework="$built/$2/$name.framework"
  shift 2
  rm -rf "$framework"
  mkdir -p "$framework"
  xcrun lipo -create "$@" -output "$framework/$name"
  xcrun strip -x "$framework/$name"
  local visible
  visible="$(xcrun nm -gjU -arch arm64 "$framework/$name" | sort)"
  if [ "$visible" != "$exports" ]; then
    printf 'The %s framework must export only its own functions, but it exports:\n%s\n' "$platform" "$visible" >&2
    exit 1
  fi
  plutil -create xml1 "$framework/Info.plist"
  plutil -insert CFBundleIdentifier -string com.gentlemobile.tinyasr.engine "$framework/Info.plist"
  plutil -insert CFBundleName -string "$name" "$framework/Info.plist"
  plutil -insert CFBundleExecutable -string "$name" "$framework/Info.plist"
  plutil -insert CFBundlePackageType -string FMWK "$framework/Info.plist"
  plutil -insert CFBundleInfoDictionaryVersion -string 6.0 "$framework/Info.plist"
  plutil -insert CFBundleShortVersionString -string 1.0 "$framework/Info.plist"
  plutil -insert CFBundleVersion -string 1 "$framework/Info.plist"
  plutil -insert MinimumOSVersion -string "$IPHONEOS_DEPLOYMENT_TARGET" "$framework/Info.plist"
  plutil -insert CFBundleSupportedPlatforms -json "[\"$platform\"]" "$framework/Info.plist"
  xcrun codesign --force --sign - "$framework"
}

cd "$module/rust"
mise exec -- rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do build "$target"; done

library=libgentle_tinyasr.dylib
package iPhoneOS device "$built/aarch64-apple-ios/release/$library"
package iPhoneSimulator simulator "$built/aarch64-apple-ios-sim/release/$library" "$built/x86_64-apple-ios/release/$library"

rm -rf "$output"
xcodebuild -create-xcframework \
  -framework "$built/device/$name.framework" \
  -framework "$built/simulator/$name.framework" \
  -output "$output"
