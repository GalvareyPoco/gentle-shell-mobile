#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../rust"
mise exec -- rustup target add aarch64-linux-android x86_64-linux-android
mise exec -- cargo build --release --locked --lib --target aarch64-linux-android --target x86_64-linux-android
