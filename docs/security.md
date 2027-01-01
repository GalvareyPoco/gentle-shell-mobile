# Security

The Gentle Shell app (this repository) is the machine owner's client. It can do on a machine what
its owner can do there through `gentle-shell-server`, and nothing the server
does not already allow. This page says what that is, how the app contains
content it does not trust, and what is known to remain.

## Security in one table

| Question | Answer |
| --- | --- |
| Who can connect? | Decided by the server, not the app. Over the tailnet, `gentle-shell-server` lets in the Tailscale user who owns the machine (from an untagged device); the phone signs in to Tailscale as that user. Over pairing, the server lets in devices its owner confirmed on the machine, and only the owner revokes them. |
| What can the app do on a machine? | What the owner can do through the server: list, open, attach and close sessions, send prompts, answer questions and approvals, use a terminal, list and read files (`fs_list`, `fs_read`), read Engram (`engram`), run git reads through `exec`, manage bots (`bot_*`), read the host's machine list (`machines`). |
| What does it never do? | Run anything that changes the machine on its own. `exec` never goes through a shell and takes only argv arrays from three closed lists: read-only git commands, the music player's status and actions, and Gentle Shell's own upgrade or update. The app reads git and the player's status by itself; the player's actions and the updates run only when the person asks. A composer line starting with `!` (sent as the session's `bash` command, as on the desktop) and the terminal run only what the person typed. No git writes, and one file write only: a file the person attached to a message, when they send it (`save_file`), which the server keeps in its own private folder (see Attached files). |
| How is untrusted content contained? | Three WebViews show content the app does not trust: HTML drawn by an agent, the remote terminal and the in-app browser (see The WebViews). The first two load one inline document under a strict Content-Security-Policy and refuse every navigation after the first load. On Android a patched `react-native-webview` fails closed, ignores downloads, and denies camera, microphone and location. A terminal link opens only after a sheet shows its host and full URL. |
| When is the microphone on? | Only while the person dictates in the composer: a tap on its mic (or Ctrl+Shift+Space / ⌃⇧Space with a hardware keyboard) starts it, and it stops on the next tap, after 5 minutes, on cancel, when the composer goes away, when something hides the whole chat, and when the app goes to the background. Permission is asked on the first dictation, never before. See Dictation below. |
| What is stored on the phone? | In app storage (AsyncStorage): the machine list (paired machines with their pinned key fingerprint), the open tabs, unsent drafts per session (their text and the names of attached files, never the files), on Android which chat a photo is being taken for while the camera is open, the appearance, the voice settings and which voice model is selected, and what the update check keeps (see The app's own updates). Voice models the person downloaded, in private storage out of device backups (see Dictation). The pairing identity key in private storage, out of device backups (see below). No passwords or tokens. |
| Encryption | WireGuard through Tailscale, or TLS 1.3 with raw Ed25519 keys for paired machines. Web Push messages are end-to-end encrypted to the app's own keys (RFC 8291) and decrypted on the phone. |

## Permissions

What the app asks the system for, and why. Everything else the libraries
would add is blocked in `app.json` (`android.blockedPermissions`, checked
by `src/notifications/__tests__/appConfig.test.ts`), and no remote-push
entitlement or receiver is built in (`plugins/withoutRemotePush.js`).

| Permission | Platforms | Asked | For |
| --- | --- | --- | --- |
| Camera (`CAMERA`, `NSCameraUsageDescription`) | Android, iOS | When the person opens Scan a QR code, or on the first tap on Take a photo | Scanning a machine's QR code or pairing link, and taking photos for a message (see Photos taken for a message). The camera plugin is built without the microphone. |
| Record audio (`RECORD_AUDIO`, `NSMicrophoneUsageDescription`) | Android, iOS | On the first dictation with a voice model | Dictation only (see below). |
| Notifications (`POST_NOTIFICATIONS` on Android 13+, the iOS notification prompt) | Android, iOS | When the person turns on notifications or live updates | Local notifications from session state, push messages over UnifiedPush, the Android live updates. |
| Promoted notifications (`POST_PROMOTED_NOTIFICATIONS`) | Android 16+ | Never: a normal permission, granted at install | Lets the one live update for the working agents show as a promoted Live Update with its status chip. |
| Foreground service (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`) | Android | Never: normal permissions, granted at install | Keeps the connection to the person's machines while an agent is active there, and for up to 15 minutes after the last one finishes, so the live notification stays current with the app in the background. Its notification is in sight while it runs; once the last one has finished, dismissing it ends the service within a minute. Settings › Notifications turns it off. |
| Install packages (`REQUEST_INSTALL_PACKAGES`) | Android | When the person taps Install on an update the first time: the app explains it, then opens Android's setting for this app | Installing the app's own update (see The app's own updates). Android still asks before each installation. |
| Photos (`NSPhotoLibraryUsageDescription`) | iOS | When the person picks images to attach | Attaching images to a message; Android's picker needs no permission. |

The Live Activity on iOS needs no permission or entitlement (no push, no
app group).

## Live updates and their actions

| Topic | Rule |
| --- | --- |
| On a locked screen | The Android live update shows only its state (private visibility with a public version); the session's text shows after unlock. |
| Approve / Deny / Answer | Nothing is answered by itself. A notification action opens the app on the session with the answer prefilled; Approve needs the phone unlocked; a stored answer is single-use, kept 5 minutes, and taken only for its own question. |
| iOS | The Live Activity has no buttons: its tap opens the session, where the question shows ([why](../modules/gentle-live-activity/README.md#why-no-approve--deny-buttons)). |
| Widget | Draws what the live updates keep; it reaches no network. |

## Pairing without Tailscale

`modules/gentle-shell-mobile-relay/rust/ffi/src/paired.rs`, on `pi-rpc`'s `remote` module.

| Topic | Rule |
| --- | --- |
| Link | `gentle-shell://pair?v=1&host&port&code&fp` is an access token while valid: never logged, never repeated in errors, kept only until Pair or Cancel; a link whose host key differs is refused before pairing. |
| Confirmation | The phone shows six digits; the machine's owner confirms them on the desktop. |
| Reconnect | Only the key whose fingerprint was pinned at pairing is accepted. |
| Device key | An Ed25519 key in the app's private storage (owner-only file), excluded from backups (Android `no_backup`, iOS `NSURLIsExcludedFromBackupKey`). Only its public parts cross the bridge. |

Not yet: sealing the key with the Android Keystore or the iOS Keychain
(`pi-rpc` loads an identity only from a file); pairing not yet run against
a LAN host on a device.

## Dictation

`src/voice`, only on a voice model the person downloaded in Settings ›
General › Voice models (`modules/gentle-recorder` records, `whisper.rn`
or `modules/gentle-tinyasr` transcribes on the phone). The app uses no speech service of the phone.

| Topic | Rule |
| --- | --- |
| Microphone | On only while dictating (see the table above). The app asks for `RECORD_AUDIO` on Android and has `NSMicrophoneUsageDescription` on iOS for this alone. Without a usable model the mic opens the Voice models page and asks for nothing. If the app is in the background when the permission is answered, nothing records. It stops when the chat is left (another tab, the Command center, another screen) and when the whole chat is hidden: by a full-screen overlay (search, Settings and Profiles, usage, providers, sessions), the browser's page on a phone, an image opened large or a surface's full view. It doesn't start again by itself. It stays on under what leaves a part of the chat in sight: a sidebar's drawer, a bottom sheet or a menu, the floating terminal, and the browser's page floating or docked on a wide window. |
| Leaving the phone | Never. Recording and transcription both happen on the phone; no audio goes to a speech service, to the machine or anywhere else. |
| To the machine | Nothing while dictating: the text is written into the draft and goes to the agent only when the person sends it. |
| Recording | One temporary WAV file in the app's private cache, at most 5 minutes long, deleted when it is transcribed, when dictation is cancelled and when it fails. Going to another chat or screen stops the microphone at once and keeps the file only until it is transcribed into the draft of the session where it was dictated. Two sessions can have one each. Leaving the app stops the microphone at once and keeps the file only until the person comes back, when it is transcribed into the draft and deleted. One left by a crash or a killed app is deleted when the app starts, and in any case before the first recording; a recording in use is never deleted by that. The text is a draft like typed text. |
| Model downloads | Only on a tap on Download or Retry, over HTTPS from huggingface.co (which may redirect to its own file hosts), at a pinned revision (`src/voice/models/catalog.ts`). The request carries no audio and no text. A file is installed only when its size and SHA-256 match the catalogue; otherwise it is deleted. TinyASR comes compressed (gzip, from `TelegramMessenger/TinyASR`): after that check it is unpacked on the phone, and the unpacked file is installed only when its own size and SHA-256 match the catalogue too. The compressed file is deleted in every case. |
| Model storage | The app's private storage, out of device backups (Android `no_backup`, iOS excluded from backup). Deleting a model in Settings removes its file. |

## Attached files

`src/conversation/files.ts` and `src/conversation/ui/files.ts`.

| Topic | Rule |
| --- | --- |
| Choosing | Only through the system's file picker, on a tap: the app sees the files picked there and no others, and asks for no storage permission. On Android the system also leaves the app a lasting permission to that one file: `expo-file-system` takes it for each file picked and has no way to give it up. The app doesn't use it after its copy is made. The person can take it back by clearing the app's storage or removing the app. |
| Copy on the phone | A file picked is copied to the app's private cache, so it can still be read when the message is sent. The copy is deleted once the machine has it, the person removes it, or it doesn't fit in the 15 MB of its message. One left by a closed app is deleted the next time a file is picked, or when the system empties the cache. On iOS the system's picker hands over a copy of its own, deleted as soon as the app's is made or fails. On Android it hands over the person's own file, which the app never deletes. |
| Leaving the phone | Only on Send, to that session's machine over the same encrypted connection. A file is read into memory once per attempt, and at most 15 MB per message. |
| Names | Untrusted on both sides. Folders, control characters, line separators and bidirectional marks are taken out of the name before it is shown or sent. |
| Path in the message | The one the server answered, never one made on the phone. It has to be absolute and free of control, line-separating and bidirectional characters; any other is refused and nothing is sent. |
| On the machine | The server keeps it in its own state folder, readable by its owner, and deletes it when it forgets the session. |

## Photos taken for a message

`src/conversation/ui/images.ts`.

| Topic | Rule |
| --- | --- |
| When the camera is on | Only while the system's own camera is open, after a tap on Take a photo, and while Scan a QR code is open. The app sees the one photo the person accepts; cancelling gives it nothing. |
| Gallery | The app doesn't save the photo there and asks for no permission to. On Android the camera is another app, which may keep a copy of its own. |
| Temporary files | The camera's photo and the reduced copy are written to the app's private cache and deleted as soon as the photo is read, also when it can't be. From then on it is only in memory, until it is sent, removed or the app closes. What an app closed meanwhile left in the folders of the picker and of the image reducer is deleted before the first photo is taken or image picked the next time, or when the system empties the cache. |
| Android closes the app while the camera is open | Before opening the camera the app keeps on the phone which chat the photo is for (its machine's address and its session) and the names of the files already in the picker's folder, never the photo, and forgets it once the photo is read, cancelled or fails. At the next start the photo the camera left goes to that chat's draft and its file is deleted. Until that ends the app also keeps that it was tried: if it is closed again meanwhile, the next start doesn't read the photo a second time. In that case, and if that machine is no longer on the phone or the photo can't be read, the file is deleted too and the app says once that the photo was lost. |
| Leaving the phone | Only on Send, as a picked image: to that session's machine over the same encrypted connection. |

`/reload` sends the server the folder and conversation it already listed for
the session, never launch settings, and only to a server that refuses it
unless the session is idle.

## The app's own updates

`src/updates` (`appUpdates.ts`, `appRelease.ts`, `appBuild.ts`, `installer.ts`) and
`modules/gentle-update`. Android only.

| Topic | Rule |
| --- | --- |
| When it asks | At start and on coming back to the front, at most once every 24 hours, and on Check for updates. A failed check doesn't count, so the next return to the app tries again. A switch in Settings › Updates turns the automatic check off. |
| Which builds | Only one signed with the release key: Android tells the app its own signing certificate, and it has to be the release's. A development build, the demo and iOS never ask. |
| What the check sends | A GET to `https://api.github.com/repos/GalvareyPoco/gentle-shell-mobile/releases/latest`, without cookies. Nothing about the person, the phone, the installed version or the machines. GitHub sees the address it comes from, as with any request. |
| What is accepted | An answer of at most 512 KB within 5 seconds: a published release, a tag `v` and three numbers, and one APK with the exact name for this phone, a SHA-256 and a size of at most 512 MB. Anything else counts as a failed check. |
| Release notes | Untrusted text: at most 8,000 characters, without hidden or text-direction characters, drawn by the app's own Markdown. No image is loaded. A link goes through the same confirmation as a terminal's (see Link confirmation). |
| Download | Only on a tap on Download or Retry. The address is built on the native side from the checked version and architecture, never taken from the answer: `https://github.com/GalvareyPoco/gentle-shell-mobile/releases/download/…`. Redirects are followed by hand, at most 5, only over HTTPS and only to `github.com`, `release-assets.githubusercontent.com` and `objects.githubusercontent.com`. It sends no cookies and not the phone's model; the file's name says its architecture. |
| The file | Exactly the size the release says: one byte more or less stops it. Its SHA-256, computed while it arrives, has to be the release's. It is written aside, renamed when whole, in a private folder out of device backups (`no_backup/app-update`), and never shared with another app. |
| Before it can be installed | After the download, and again right before installing: the SHA-256, the same package, exactly the installed app's signing certificates, not debuggable, a greater `versionCode` and the version the release says. Anything else is deleted and said. The bytes handed to Android are hashed as they are copied into its installer. |
| Installing | Only on a tap on Install, through Android's `PackageInstaller`, which always asks the person (`USER_ACTION_REQUIRED`; the permission to update without asking isn't declared). Its answer comes to a receiver that isn't exported. A dialog that was closed without an answer is shown once more on coming back, and then counts as cancelled. The system log gets Android's own reason and the kind of each error, never an address or a path. No file provider is needed. |
| What is under way | Before Android's dialog opens, the drafts are saved; if they can't be, it doesn't open and says so. Nor does it while someone dictates or a message is on its way. |
| Open in GitHub | Always there. It opens the release's page in the browser, after the link confirmation; its address is built from the checked version. |
| Kept on the phone | When it last checked, the release it found, the skipped or put-off version, and the switch. The downloaded file stays until it is installed, skipped or the app starts again; a half one is deleted at once, or at the next start if the app was closed. The one exception: Android may close the app when the person gives the permission, so for 10 minutes after opening that setting a start keeps the whole file. It is never installed without a new tap, and is checked again. |

## Git reads

The Git screens (`src/git/commands.ts`) build each command as an
argv array that starts with `git -c core.fsmonitor=false`. Diffs also pass
`--no-ext-diff`, `--no-textconv`, `--no-optional-locks` and
`diff.autoRefreshIndex=false`, so a repository's configuration cannot start
an external diff, a textconv program or a filesystem monitor. Output cut short
by the server is never parsed as complete. Only reads are built: status,
diff, branch, for-each-ref and log.

## The WebViews

| WebView | Where | Policy |
| --- | --- | --- |
| Agent HTML (`gentle_ui` html surfaces) | `src/ui/SandboxedHtml.tsx`, `src/genui/kinds/HtmlView.tsx` | `default-src 'none'`; inline scripts and styles; images and media from `data:`/`blob:`; `connect-src`, `frame-src`, `form-action`, `base-uri` all `'none'`. No file access or storage. |
| Terminal | `src/terminal` | The same policy (images `data:` only), xterm.js bundled into the page, no CDN. Links and paths go through a confirmation sheet (see What the terminal page can ask for). |
| Browser | `src/browser` | http(s) pages only, no bridge to the app; agent canvases must be loopback URLs; the agent-pages tray and URL length are capped. Plain http is allowed only in WebViews on iOS. |

The agent HTML and terminal WebViews refuse every navigation after the
first load in `onShouldStartLoadWithRequest`.

### The `react-native-webview` patch

`patches/react-native-webview@14.0.1.patch`, applied by pnpm on
install and guarded by two tests (`src/ui/__tests__/webviewPatch.test.ts`,
`src/terminal/__tests__/webviewGeolocation.test.ts`). Android only. Its four
changes:

| Hunk | File | Upstream | Patched |
| --- | --- | --- | --- |
| Navigation fails closed | `RNCWebViewClient.java` | If JavaScript did not answer a navigation within 250 ms (or the wait was interrupted), the page loaded. | It is refused (`return true`). |
| No downloads | `RNCWebViewManagerImpl.kt` | A `DownloadListener` saved whatever a page started downloading into the public Downloads folder, with the page's cookies; JavaScript could not refuse it. | The listener is removed; WebView ignores downloads. |
| Permissions denied | `RNCWebChromeClient.java` | Camera or microphone was granted at once when the app held that Android permission. | `request.deny()` for every request. |
| Geolocation denied | `RNCWebChromeClient.java` | Location was granted at once when the app held `ACCESS_FINE_LOCATION`. | `callback.invoke(origin, false, false)`: denied, not remembered. |

The details, and how to carry the patch to a new version, are in
[`patches/README.md`](../patches/README.md).

### Link confirmation

A tap on a terminal link (an OSC 8 hyperlink or a plain http(s) address), or on
one in the app's release notes, never opens a browser directly. A sheet asks "Open this link?" and
shows the host above the full URL; it appears above the soft keyboard. Links are refused, with the
reason, when they contain characters other than plain ASCII, when the host is
a punycode (`xn--`) name that could imitate another, when the host is a number
the system would read as a different address than the one shown (only a plain
`a.b.c.d` opens), or when they are longer than 2048 characters
(`src/terminal/ui/LinkSheet.tsx`).

### What the terminal page can ask for

The page only posts messages; `readPageEvent`
(`src/terminal/ui/TerminalScreen.tsx`) checks each one and drops any other:
its size, the keys typed (a drag over a program that takes a wheel sends
xterm's arrows or mouse reports the same way), the cursor-key mode, a link (at most 4096
characters) and a path (at most 1024 characters, with an optional line and
column from 1 to 9,999,999, and no control, invisible or text-direction
characters), whether something is selected, and the selected text.

The page has no message that writes the clipboard, and doesn't send what is
selected by itself. Only a tap on the native Copy button asks for it, with a number; the
app takes one answer, with that number, of at most 262,144 characters, removes
control and text-direction characters and trailing spaces, and writes it.

A path opens a sheet; the page can't open a file. To show the full path, the
app asks that machine for the shell's folder (`terminal_list`), the home
folder for `~/`, the repository's root (the read-only `git rev-parse`, only
with `exec`), a 0-byte `fs_read` (a regular file's size, no content) and
folder listings (`fs_list`). No file content is read until Open is tapped.
Only a regular file or a folder opens, only on that machine, only with its
`files` capability, and with the file viewer's usual limits. The path is
shown as plain text, without hidden characters.

## Residual risks

Known and recorded; not fixed yet.

| Risk | Why it remains |
| --- | --- |
| Git reads on an untrusted repository can still run its `filter.*.clean` programs. | Same as the desktop: git can run a repository's configured clean filter. |
| The untracked-file diff assumes a Unix host. | Not built for Windows hosts. |
| WebRTC and DNS prefetch are not closed by the page policy. | Same as the desktop; CSP does not cover them. |
| Loopback and private-network links open after confirmation, and the sheet does not say they are local. | Recorded after verification; not changed yet. |
| A page taken over by hostile output could post a path without a tap; the app would then look it up (names and sizes only) and show the sheet. | Same as links: the app can't tell a real tap from the page's word. |
| An accepted IPv6 host is shown as written, not in its canonical form. | Same address; display only. |
| A line with whitespace before `!` still runs as a command. | Same as the desktop. |
| Restoring focus makes the terminal send a focus report to a shell that asked for one. | xterm.js behavior. |
| On iOS, the WebView protections (geolocation, media capture) are not checked. | The `react-native-webview` patch is Android only. |
| The pairing key is not sealed by the Keystore or Keychain. | `pi-rpc` loads an identity only from a file. |
| Who controls the GitHub repository can offer a release, with its SHA-256. | It installs only if it is signed with the release key, which isn't in the repository. |

## Third-party content

The terminal bundles Symbols Nerd Font Mono 3.5.1, whose icon sets come under
several licenses (CC BY 4.0, OFL 1.1, Apache 2.0, MIT, and one set its
upstream README lists as "unlicensed"):
[`assets/terminal/README.nerd-fonts.md`](../assets/terminal/README.nerd-fonts.md).
The app lists every bundled notice in Settings › About.

## Reporting a problem

Do not post a vulnerability anywhere public. Follow
[`SECURITY.md`](../SECURITY.md): GitHub's private vulnerability reporting.
Say what is affected, how to reproduce
it, and which build (commit) you ran.

A problem in `gentle-shell-server` itself belongs to the
[Gentle Shell Desktop](https://github.com/Gentleman-Programming/gentle-shell-gpui)
project and its own security policy.
