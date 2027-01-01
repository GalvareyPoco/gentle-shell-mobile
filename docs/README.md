# Documentation

`gentle-shell-mobile` is the native mobile client for `gentle-shell-server`;
the app itself is called **Gentle Shell**. It is an independent companion
app, not an official Gentle Shell product: an Expo + React Native app on a
thin Rust connection core that reuses `pi-rpc` from Gentle Shell Desktop.
The gentle-shell and gentle-pi names and logos belong to their owner (see
the notice in the [root README](../README.md)).

## What to read for what you're doing

| You're going to… | Read |
| --- | --- |
| Understand the pieces and where a feature lives | [`architecture.md`](architecture.md) |
| Work on dictation or the voice models | [`architecture.md#dictation`](architecture.md#dictation) |
| Work on the Android live update or the widget | [`architecture.md#the-android-live-update`](architecture.md#the-android-live-update) |
| Change the bridge between Rust and TypeScript | [`architecture.md#the-bridge-contract`](architecture.md#the-bridge-contract) |
| Set up a fresh clone, build for Android or iOS, sign a release, run the tests | [`development.md`](development.md) |
| Follow a newer Gentle Shell server | [`development.md#moving-the-pi-rpc-pin`](development.md#moving-the-pi-rpc-pin) |
| Review what the app may do on a machine, or touch a WebView | [`security.md`](security.md) |
| Report a security problem | [`../SECURITY.md`](../SECURITY.md) |
| Build or change a screen so it matches the desktop | [`design/desktop-look.md`](design/desktop-look.md) |
| Change appearance settings, themes or animated backdrops | [`design/appearance-and-scenes.md`](design/appearance-and-scenes.md) |
| Know every screen, build step and difference from the desktop | [`app.md`](app.md) |
| Open an issue or a pull request | [`../CONTRIBUTING.md`](../CONTRIBUTING.md) |
| Cut a release, or check the name and trademark rules | [`publishing.md`](publishing.md) |

## Quick map

```text
(repository root: the Expo app — App.tsx, app.json, package.json, mise.toml)
├── assets/                    # icons, fonts, the terminal's bundled xterm.js
├── modules/
│   ├── gentle-shell-mobile-relay/   # the bridge as a Turbo Module (generated, committed)
│   │   └── rust/                    # its Cargo workspace
│   │       ├── ffi/                 # the Rust side of the bridge (UniFFI) on pi-rpc: tailnet, pairing, MagicDNS
│   │       └── core/                # a relay client on pi-rpc, and gsm-probe (command-line check)
│   ├── gentle-app-icon/       # theme-matched app icons
│   ├── gentle-keys/           # hardware-keyboard shortcuts
│   ├── gentle-recorder/       # dictation's microphone, the phone's hardware, the voice models' folder
│   ├── gentle-tinyasr/        # the TinyASR voice engine (vendored Rust) and its model unpacking
│   ├── gentle-unifiedpush/    # Android Web Push through UnifiedPush, live updates
│   ├── gentle-update/         # Android: the app's own update: download, checks, installer
│   ├── gentle-widget/         # Android home-screen widget
│   ├── gentle-live-activity/  # iOS Live Activity (build flag GENTLE_LIVE_ACTIVITY=1)
│   └── optionalNative.ts      # one loader: null when a build lacks a module
├── patches/                   # the react-native-webview security patch
├── plugins/                   # Expo config plugins
├── scripts/                   # android-debug.sh (one-command APK), rust-android.sh, generators
├── targets/                   # the iOS Live Activity widget's Swift
└── src/                       # the app: relay client, screens, features
docs/
├── app.md, architecture.md, development.md, security.md, publishing.md
├── images/                        # architecture graphics (SVG) and screenshots
└── design/
    ├── desktop-look.md            # the desktop's look, adapted to a phone
    └── appearance-and-scenes.md   # appearance settings and backdrop scenes
```
