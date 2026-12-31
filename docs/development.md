# Development

How to build the Gentle Shell app from a fresh clone, run it on an emulator,
a simulator or a device, sign a release, and check your changes. Every
command runs from the repository root unless it says otherwise.

## Quick path

```bash
git clone https://github.com/GalvareyPoco/gentle-shell-mobile.git
cd gentle-shell-mobile
mise trust && mise install      # Rust 1.100.1 with its Android and iOS targets, and Node
npm install -g pnpm             # or your package manager (see "pnpm" below)
pnpm install
pnpm android                    # Rust for Android, then expo run:android
pnpm ios                        # on a Mac: Rust for iOS, then expo run:ios
```

Then check your change: `pnpm test`, `pnpm typecheck`, `pnpm lint`, and the
[Rust checks](#rust-checks) if you touched the Rust core.

## Toolchain

| Tool | Version | Why |
| --- | --- | --- |
| [mise](https://mise.jdx.dev) | any | Pins Rust (1.100.1, with the Android and iOS targets) and Node (`mise.toml`). Run cargo as `mise exec -- cargo …`. |
| pnpm | `packageManager` in `package.json` (12.16.1) | The app's packages and the WebView patch (`patchedDependencies`). |
| Android SDK | in `$ANDROID_HOME` (default `~/Android/Sdk`) | Gradle, adb, the emulator. |
| Android NDK | 27.1.12297006 | Builds the Rust library for Android. |
| JDK | 17 or 21 | What Gradle 9.4 accepts for its daemon. |
| `cargo-ndk` | installed by the build script into `.tools/` (git-ignored) | Cross-compiles the relay bridge. |
| Xcode, CocoaPods | iOS only, on a Mac | The iOS build. |

### pnpm

mise does not install pnpm. Install it yourself, with
`npm install -g pnpm` (npm comes with mise's Node) or your system's package
manager. Any recent pnpm works: it reads `"packageManager": "pnpm@12.16.1"`
in `package.json` and switches to that version for this repository.

## Layout

The repository root is the Expo app (`package.json`, `app.json`, `App.tsx`,
`src/`, `assets/`, `plugins/`, `targets/`, `modules/`). The Rust code lives
inside the native module that links it:
`modules/gentle-shell-mobile-relay/rust/` is its own Cargo workspace with
`ffi/` (crate `gentle-shell-mobile-ffi`, library `gentle_shell_mobile`, the
UniFFI bridge that `ubrn` builds) and `core/` (crate
`gentle-shell-mobile-core`, a relay client and the `gsm-probe` binary). Run
cargo from that folder.

The TinyASR voice engine is a second, separate Cargo package:
`modules/gentle-tinyasr/rust/` (crate `gentle-tinyasr`) is our C interface
over `rust/tinyasr/`, the vendored engine, which is never edited
([its origin](../modules/gentle-tinyasr/rust/tinyasr/README.md)). Nothing it
builds is committed, so a clean clone needs `pnpm rust:android` or
`pnpm rust:ios` before the native build: without them Gradle stops and names
the missing library, and Xcode fails to link.

## Scripts

| Script | Does |
| --- | --- |
| `pnpm android` | `pnpm rust:android`, then `expo run:android` (builds for the connected device's ABI). |
| `pnpm ios` | `pnpm rust:ios`, then `expo run:ios`. |
| `pnpm start` | Metro alone (for a dev client already installed, or Expo Go on the demo relay). |
| `pnpm rust:android` | `scripts/rust-android.sh`: the Rust targets, `cargo-ndk` into `.tools/`, then `ubrn build android --and-generate` in the relay module; and `modules/gentle-tinyasr/scripts/rust-android.sh`: the TinyASR static library for both ABIs, in its `rust/target/`. |
| `pnpm rust:ios` | `ubrn build ios --release --and-generate` in the relay module, then `modules/gentle-tinyasr/scripts/rust-ios.sh`: `ios/GentleTinyasrFramework.xcframework` for devices and the simulator (a Mac). |
| `pnpm rust:check` | `cargo check` in `modules/gentle-shell-mobile-relay/rust` and in `modules/gentle-tinyasr/rust`. |
| `pnpm test` | Jest (jest-expo), against the in-memory demo relay. |
| `pnpm test:probes` | The mutation probes (`jest.probes.config.js`). |
| `pnpm typecheck` | `tsc --noEmit`. |
| `pnpm lint` | `expo lint` (ESLint 9, eslint-config-expo, and the repository's own rules in `eslint.config.js`). |
| `scripts/android-debug.sh` | One-command debug APK for both ABIs (below). |

## Build the Android app

```bash
scripts/android-debug.sh
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

One APK carries both ABIs the Rust library is built for:

| ABI | Runs on |
| --- | --- |
| `arm64-v8a` | Phones and tablets |
| `x86_64` | The Android emulator on a PC |

The script adds the Rust targets `aarch64-linux-android` and
`x86_64-linux-android`, runs `pnpm install`, builds the Rust libraries
(`pnpm rust:android`: the relay bridge with its Turbo Module bindings, and
TinyASR), runs `expo prebuild` and then
`./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a,x86_64`. The
ABI list matters: the Rust library is not built for `armeabi-v7a` or `x86`.
`pnpm android` (`expo run:android`) builds for the connected device's ABI
only.

The app's Android package id is `com.gentlemobile.app`. The debug APK is a
dev client that loads the JavaScript from Metro:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8081 tcp:8081          # a USB device reaches Metro on your computer
pnpm exec expo start --dev-client
```

The Rust bridge alone, by hand, for one target:

```bash
NDK=$ANDROID_HOME/ndk/27.1.12297006/toolchains/llvm/prebuilt/linux-x86_64/bin
cd modules/gentle-shell-mobile-relay/rust
mise exec -- rustup target add aarch64-linux-android
CC_aarch64_linux_android=$NDK/aarch64-linux-android24-clang \
AR_aarch64_linux_android=$NDK/llvm-ar \
CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=$NDK/aarch64-linux-android24-clang \
  mise exec -- cargo build -p gentle-shell-mobile-ffi --target aarch64-linux-android
```

What is generated and what is committed: [`app.md`](app.md#what-is-committed-and-what-is-generated).

## Release signing

Release APKs are signed with one keystore kept outside the repository, so
each new version installs as an update over the last one. Nothing secret is
in the repository (`*.keystore`, `*.jks` and similar are git-ignored).

| File | Holds |
| --- | --- |
| `~/.config/gentle-shell-mobile/release.keystore` | The keystore, key alias `gentle-shell-mobile`. |
| `~/.config/gentle-shell-mobile/keystore.password` | Its password (one line; the key uses the same password), readable only by you. |

Create them once, and back both up: with a lost keystore, users must
uninstall the app to get a newer version.

```bash
mkdir -p ~/.config/gentle-shell-mobile && chmod 700 ~/.config/gentle-shell-mobile
(umask 077; openssl rand -base64 24 > ~/.config/gentle-shell-mobile/keystore.password)
keytool -genkeypair -v -storetype PKCS12 -keyalg RSA -keysize 4096 -validity 10000 \
  -alias gentle-shell-mobile -dname "CN=gentle-shell-mobile" \
  -keystore ~/.config/gentle-shell-mobile/release.keystore \
  -storepass:file ~/.config/gentle-shell-mobile/keystore.password
```

`plugins/withReleaseSigning.js` writes the check into the generated
`android/app/build.gradle` at `expo prebuild`; Gradle evaluates it on every
build. With both files present, the `release` build type is signed with
them; without them it falls back to Expo's debug key and the release build
warns about it. The password is read from its file at build time and never
written into the project.

`plugins/withAbiSplits.js` makes Gradle build one release APK per
architecture (no universal APK), so phones install only the arm64-v8a
libraries. It keeps to the architectures the relay's Rust library is built
for, arm64-v8a and x86_64; debug builds still produce one `app-debug.apk`.
Build a release with:

```bash
pnpm rust:android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

The APKs are `app-arm64-v8a-release.apk` (phones) and
`app-x86_64-release.apk` (emulators) in
`android/app/build/outputs/apk/release/`; both share one `versionCode`. Run
`pnpm rust:android` and Gradle together: the Rust step regenerates
`modules/gentle-shell-mobile-relay/src/generated/`, and bundling an older copy
makes the app stop at start with a UniFFI checksum mismatch. Check each signed
APK with `apksigner verify --print-certs <apk>`.

## Build the iOS app

On a Mac with Xcode, CocoaPods, mise and pnpm. Prepare once per checkout:

```bash
mise trust && mise install      # Rust with the iOS targets, and Node
pnpm install
pnpm rust:ios                   # Rust for device and simulator, then the bindings
npx expo prebuild --platform ios
(cd ios && LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install)        # the locale matters over SSH
```

`expo prebuild` names the Xcode workspace and scheme after the app
(`GentleShell`); check with `ls ios/*.xcworkspace`. `pnpm ios` does all of
this and runs the app in one step.

### Simulator

```bash
xcodebuild -workspace ios/GentleShell.xcworkspace -scheme GentleShell \
  -configuration Release -sdk iphonesimulator \
  -destination 'platform=iOS Simulator,name=iPhone 16 Pro' \
  -derivedDataPath ios/build build
xcrun simctl install booted ios/build/Build/Products/Release-iphonesimulator/GentleShell.app
xcrun simctl launch booted com.gentlemobile.app
```

### A device

Open `ios/GentleShell.xcworkspace` in Xcode, select the `GentleShell`
target, pick your team under **Signing & Capabilities** (or set
`ios.appleTeamId` in `app.json`), choose your iPhone or iPad and run. A free
Apple account works for your own devices, with its limits (a short
provisioning lifetime and a few apps per device). Build signed builds from
Xcode on the Mac itself: signing over SSH fails while the login keychain is
locked (`errSecInternalComponent`).

### Live Activity build

The Live Activity and Dynamic Island need a widget extension, which
`plugins/withLiveActivity.js` adds only when the build asks for it:

```bash
GENTLE_LIVE_ACTIVITY=1 npx expo prebuild --platform ios --clean
(cd ios && LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install)
```

Then build and install from Xcode with a signing team (the plugin copies the
app target's team to the extension, whose bundle id is the app's plus
`.LiveActivity`; its target is `GentleLiveActivityExtension`). Without the
flag the project has no extension and the app reports Live Activities as
unsupported. Details:
[`modules/gentle-live-activity/README.md`](../modules/gentle-live-activity/README.md).

## Tests

```bash
pnpm test                               # Jest (jest-expo)
pnpm test:probes                        # mutation probes
pnpm typecheck                          # tsc --noEmit
pnpm lint                               # expo lint
```

| Suite | What it covers |
| --- | --- |
| `pnpm test` | The relay client, the conversation model, rules and screens, against the in-memory demo relay (`src/relay/fakeTransport.ts`). Nothing needs a server or a device. |
| `pnpm test:probes` | Mutation checks (`*.probes.test.ts(x)`) that prove a guard test catches the faults it is meant to. Kept out of the default run; run them before a release or after touching a guarded area. |
| Kotlin unit tests | Web Push decryption, the live update and widget models, the dictation recorder, the app's own update, the TinyASR module's unpacking and results (below). |
| Rust tests | The relay bridge and the TinyASR interface ([below](#rust-checks)). |

A helper that only tests use goes in `src/testing`, never beside the code it
helps to test; lint and a test check it
([where they live](architecture.md#test-helpers)).

Without pnpm on the path, the same tools run from the repository root as
`./node_modules/.bin/jest`, `./node_modules/.bin/tsc --noEmit` and
`./node_modules/.bin/eslint --no-cache .`.

The Android modules' Kotlin unit tests run with Gradle after `expo prebuild`:

```bash
cd android
./gradlew :gentle-unifiedpush:testDebugUnitTest :gentle-widget:testDebugUnitTest
./gradlew :gentle-recorder:testDebugUnitTest
./gradlew :gentle-update:testDebugUnitTest
./gradlew :gentle-tinyasr:testDebugUnitTest      # after pnpm rust:android
```

Run the recorder's tests on their own, not together with the first C++ build
(`whisper.rn` and the other native code). Under that load its first test can
time out.

### Check the bundle

```bash
npx expo export --platform android      # into dist/ (git-ignored)
```

Run it after adding or changing a dependency. Jest can pass while the real
bundle fails, because tests mock native packages. For example, `whisper.rn`
has no main entry, so only `whisper.rn/index` resolves.

## Rust checks

In `modules/gentle-shell-mobile-relay/rust`:

```bash
mise exec -- cargo fmt --all
mise exec -- cargo clippy --workspace --all-targets -- -D warnings
mise exec -- cargo test --workspace        # the bridge against a loopback fake relay
```

In `modules/gentle-tinyasr/rust` (plain `cargo fmt`: `--all` would also
rewrite the vendored engine):

```bash
mise exec -- cargo fmt
mise exec -- cargo clippy --all-targets -- -D warnings
TINYASR_MODEL=<en-es-it-pt.tzf> TINYASR_SPANISH_WAV=<clip.wav> TINYASR_ENGLISH_WAV=<clip.wav> \
  mise exec -- cargo test --release
```

The model and the clips (16 kHz, mono, 16-bit, one spoken sentence) stay
outside the repository. Without those variables the tests that need them
print `SKIPPED` and pass. The Kotlin test that unpacks the real model reads
`TINYASR_MODEL_GZ` in the same way.

From the repository root, `pnpm rust:check` runs `cargo check` in both.
After changing the relay's exported Rust API, regenerate the bindings
(`pnpm rust:android`, and `pnpm rust:ios` on a Mac) and commit them.

`gsm-probe` checks the connection against a real server from a computer on
the tailnet, signed in as the server's owner:

```bash
cd modules/gentle-shell-mobile-relay/rust
mise exec -- cargo run --bin gsm-probe -- <host>.<tailnet>.ts.net
mise exec -- cargo run --bin gsm-probe -- <host>.<tailnet>.ts.net --open /some/folder
```

`--open` starts a real agent on that machine, sends it nothing, and closes it.

## The emulator

1. Install a system image (the AVD does not boot without one), for example
   `sdkmanager "system-images;android-35;google_apis;x86_64"`.
2. Create an AVD on it and start it; it appears as `emulator-5554`.
3. Install the official Tailscale app in the emulator and sign in as the
   machine's owner, or use a pairing link instead.
4. Install the APK from the build script and open the app. With the native
   module loaded the machine list starts empty (no demo machines).
5. To watch the emulator from another window, mirror it with
   `scrcpy -s emulator-5554`.

### Test dictation with recorded speech

The emulator can take a recording as its microphone, so you can repeat the
same test without speaking.

1. Start the emulator with its gRPC service:

   ```bash
   emulator -avd <name> -grpc 8554
   ```

   Without `-grpc-use-token` or `-grpc-use-jwt`, calls to that port need no
   authorization. Use it only on a computer and network you trust.
2. In the app, download a model in Settings › General › Voice models.
   Whisper Tiny is the smallest.
3. Generate a client from
   `$ANDROID_HOME/emulator/lib/emulator_controller.proto`.
4. Prepare raw PCM: 16 kHz, mono, signed 16-bit little endian, without the
   WAV header. That is the format the app records.
5. Tap the mic, then stream the PCM to `EmulatorController.injectAudio` as
   `AudioPacket` messages. In the first one set `format` to
   `samplingRate: 16000`, `channels: Mono`, `format: AUD_FMT_S16`. Keep each
   packet under 300 ms of audio, which is all the emulator buffers.
6. When the stream ends, tap the mic again and read the draft.

The emulator is not a guide to speed: a phone's processor is different.

## A device over the network

A phone on the same tailnet can be reached with adb instead of a cable:

```bash
adb tcpip 5555                          # once, with the USB cable attached
adb connect <phone-tailnet-address>:5555
adb install -r --user 0 app-debug.apk
```

- It lasts until the phone reboots.
- Use one adb binary (`$ANDROID_HOME/platform-tools/adb`); several on one
  computer confuse each other.
- Pass `--user 0`: without it, a phone with a work profile can also get the
  app installed in that profile.
- With the phone's screen locked only installs and logs work, not the UI.

## The device check

After a change to what the person sees or touches, on the emulator, the
simulator or a device:

1. Install the build (on Android with `--user 0`) and open it; Settings ›
   About says **Native relay**.
2. Add the host; it connects, and its other reachable machines appear "via
   &lt;host&gt;", each Connected.
3. Open a session from the left drawer: its history renders, the composer
   card shows model, effort, context and cost, and the status icons sit
   above it.
4. Open the right drawer: the file tree, the changes count and the branch.
5. Open a terminal, type `echo gn-ok`, see `gn-ok`; the prompt's Nerd Font
   glyphs render; tap a link and get the confirmation sheet above the
   keyboard.
6. End the probe terminal and leave no session you started running.
7. Write down in the pull request what you saw and what you did not
   exercise.

## Moving the `pi-rpc` pin

`pi-rpc` comes from the Gentle Shell Desktop repository, pinned by `rev` in
both `modules/gentle-shell-mobile-relay/rust/ffi/Cargo.toml` and
`modules/gentle-shell-mobile-relay/rust/core/Cargo.toml`. A server refuses a
client whose relay protocol version is not exactly its own. To follow a
newer server:

1. Change `rev` in both files to the same commit.
2. Read the relay protocol (`crates/pi-rpc/src/remote/relay.rs` there) for
   changed messages, and update `src/relay/protocol.ts`.
3. `mise exec -- cargo test --workspace` in
   `modules/gentle-shell-mobile-relay/rust`, then `gsm-probe` against that
   server.
4. If the exported Rust API changed, run `pnpm rust:android` (and
   `pnpm rust:ios` on a Mac) and commit the regenerated bindings.
5. Rebuild the app and run the device check.
