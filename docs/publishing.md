# Releasing and publishing

How a version of the app is released, and the rules every release, doc and
screenshot follows. There is no CI/CD yet: releases are built by hand.

## Quick path

1. Bump `version` in `package.json` and `app.json` (and the Android
   `versionCode` / iOS build number when they are set).
2. Run the checks: `pnpm test`, `pnpm test:probes`, `pnpm typecheck`,
   `pnpm lint`, and the [Rust checks](development.md#rust-checks).
3. Build a signed release APK
   ([release signing](development.md#release-signing)) and verify it with
   `apksigner verify --print-certs`.
4. Run the [device check](development.md#the-device-check) on the release
   build.
5. Create a GitHub release with the tag `v<version>`, the APKs attached
   under their names and short notes on what changed
   ([what the app reads](#what-the-app-reads-from-a-release)).

## What the app reads from a release

The installed Android app asks GitHub for the latest release and offers it
([security](security.md#the-apps-own-updates)). A release that breaks one of
these rules is not offered to anyone.

| Part | Rule |
| --- | --- |
| Tag | `v<version>`, with a stable version of three numbers, greater than the one before. |
| APKs | `gentle-shell-mobile-<version>-arm64-v8a.apk` and `gentle-shell-mobile-<version>-x86_64.apk`: Gradle's `app-<abi>-release.apk`, renamed. `src/updates/__tests__/appRelease.test.ts` ties these names to the ones the app looks for. |
| SHA-256 | GitHub adds it to each file it receives (`digest`). The app needs it. |
| `versionCode` | Greater than the last release's. The app deletes a download whose code isn't greater than the installed one, and Android refuses it too. |
| Version name | The APK's own version is the tag's. The app deletes a download that says another. |
| Signing key | The release keystore. The app knows its own release builds by that certificate (`RELEASE_CERTIFICATE` in `src/updates/appBuild.ts`), so a new key needs a new value there. An update signed with another key is deleted: a new key breaks updating for everyone, who would have to uninstall the app. |
| Notes | People read them inside the app, under What's new: Markdown, at most 8,000 characters (the rest is cut), written for them. Images show as links. |
| Draft or pre-release | Never offered. |

## Name and trademark

| Topic | Rule |
| --- | --- |
| Repository and package names | `gentle-shell-mobile`, used only to say what the app works with. |
| Launcher label and icon | "Gentle Shell" with the desktop's pixel rose, under the README's independence and trademark notice. |
| Notice | Every README keeps the "independent companion app, not an official Gentle Shell product" notice and the trademark notice. |
| Package / bundle id | `com.gentlemobile.app` on Android and iOS. Never change it: a new id breaks updates. Never put `gentleshell`, `gentle-shell` or `gentle-pi` in an id. |
| If the mark owner asks | The app and the repository are renamed. |

The gentle-shell™ and gentle-pi™ names and logos are trademarks of Alan
Buscaglia ([TRADEMARKS.md](https://github.com/Gentleman-Programming/gentle-shell/blob/main/TRADEMARKS.md)).
The MIT License covers the code, not the marks.

## Keep private data out

Code, tests, docs and screenshots never carry real hostnames, tailnet
names, IPs, emails, device names, folders, session titles or tokens.

| Instead of | Use |
| --- | --- |
| A machine name | `<host>.<tailnet>.ts.net`, `box.tail1.ts.net` |
| A Tailscale IP | An address in `100.64.0.0/10`, for example `100.64.0.1` |
| A real project folder | `/some/folder`, `~/projects/demo` |
| Screenshots | The built-in demo data (the in-app demo relay), never a real machine |

## Third-party assets

The app bundles Nerd Fonts icon sets under several licenses (one listed
upstream as "unlicensed"), MIT scenes and one CC BY-SA 4.0 example picture.
Settings › About lists every notice; check it still matches what is bundled
before a release.

## Checklist

- [ ] Version bumped, `versionCode` greater than the last release's; checks green.
- [ ] Release APK signed with the release keystore, verified.
- [ ] Device check done on the release build.
- [ ] Screenshots, if changed, come from demo data.
- [ ] No private values in the diff since the last release.
- [ ] GitHub release created with both APKs, named as the app looks for them, and notes people can read in the app.
