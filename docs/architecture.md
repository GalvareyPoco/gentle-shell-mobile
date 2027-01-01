# Architecture

The app is a TypeScript client with a thin native connection. Rust owns the
connection; TypeScript owns the protocol and everything the person sees.

![System overview: the app's React Native UI and Rust core connect over Tailscale or TLS pairing to gentle-shell-server, which runs the Pi agents; notifications arrive locally, through ntfy or Web Push, and as an iOS Live Activity](images/architecture-overview.svg)

| Graphic | Shows |
| --- | --- |
| [System overview](images/architecture-overview.svg) | The app, the network paths (Tailscale or TLS pairing), the server and its agents, and the live-notification paths. |
| [Message flow](images/message-flow.svg) | One turn: a prompt out, events streamed back, a generated-UI card, and an edit going back as `/gentle-ui:event`. |
| [Inside the app](images/app-modules.svg) | The app's layers: shell, features, machines and the relay client, native modules. |
| [Dictation](images/voice-dictation.svg) | How a voice model is downloaded and checked, and how speech becomes a draft on the phone. |
| [Android live update](images/live-update.svg) | What feeds the notification and the widget, and when a session leaves them. |

## The pieces

![Inside the app: screens and shell, features, machines and the relay client over a transport seam, and the native modules, including the Rust relay core and the two modules the Voice feature uses](images/app-modules.svg)

| Piece | Path | Owns |
| --- | --- | --- |
| Rust core | `modules/gentle-shell-mobile-relay/rust/ffi` (library `gentle_shell_mobile`) | Dialing a tailnet address (with a MagicDNS fallback), pairing and paired connections over TLS, the `hello` exchange, framing, keepalive. Built on `pi-rpc`, pinned to a Gentle Shell Desktop commit. |
| Turbo Module | `modules/gentle-shell-mobile-relay` | The generated bindings (uniffi-bindgen-react-native 0.31.0-8) that load the Rust library into the app. Committed, so the app type-checks without a Rust toolchain. |
| Transport seam | `src/relay/index.ts`, `transport.ts` | Picks the native module when it is present, else the in-memory demo relay (Jest, Expo Go). Settings › About says which one runs. |
| Relay client | `src/relay/client.ts` | One per machine: connection state, request ids, answer matching, request timeouts, reconnects, the remote tools as typed methods. |
| App | `src` | Screens, the conversation model, every feature. |
| Other native modules | `modules/gentle-*` | Local Expo modules autolinked from `modules/` (see below). |
| Config plugins | `plugins` | `withoutRemotePush` (no APNs/FCM entitlement or receiver), `withCleartextPages` (http pages in the browser WebView only), `withAppIcons` (alternate icons and splash per theme), `withLiveActivity` (the iOS widget extension, only with `GENTLE_LIVE_ACTIVITY=1`). |
| Probe | `modules/gentle-shell-mobile-relay/rust/core` (`gsm-probe`) | A command-line check of the connection against a real server. |

### Local native modules

| Module | Platforms | Owns |
| --- | --- | --- |
| `gentle-shell-mobile-relay` | Android, iOS | The Rust core as a Turbo Module (above). |
| `gentle-app-icon` | Android, iOS | The app icon of the selected theme: iOS alternate icons; Android launcher activity-aliases and, on Android 13+, the next launch's splash. |
| `gentle-keys` | Android, iOS | Hardware-keyboard chords sent as `onKey` events (React Native 0.88 sends none on iOS). |
| `gentle-unifiedpush` | Android | The UnifiedPush registration, RFC 8291 Web Push decryption with the app closed, and the live updates: one ongoing notification for the working agents (promoted with a status chip on Android 16), its Approve / Deny / Answer actions, kept 15 min after the agents finish, and the foreground service that keeps the app awake while an agent is active ([README](../modules/gentle-unifiedpush/README.md)). |
| `gentle-widget` | Android | The home-screen widget, drawn from what the live updates keep; no network. |
| `gentle-recorder` | Android, iOS | Dictation's microphone: a 16 kHz mono WAV in the private cache with live levels, the microphone permission, the phone's memory and cores, and the no-backup folder of the voice models. |
| `gentle-tinyasr` | Android, iOS | The TinyASR voice engine (vendored Rust) with its voice detector: loads a model, transcribes a WAV off the main thread, stops and releases; and unpacks the downloaded model, installing it only if its size and SHA-256 match. |
| `gentle-update` | Android | The app's own update: what Android says of the installed app (version, signing certificates, architectures), the download, the checks of the APK and Android's installer. |
| `gentle-live-activity` | iOS | The Live Activity and Dynamic Island through ActivityKit, updated by the running app (no push); inert unless the build has the extension ([README](../modules/gentle-live-activity/README.md)). |

Every module but the relay loads through one loader,
`modules/optionalNative.ts` (`loadOptionalNative`): a build
without the module, Jest and Expo Go get `null` instead of a crash, and the
feature says it is unavailable. The npm module `whisper.rn` (whisper.cpp,
which runs the Whisper and Parakeet models) is optional the same way, through
`src/voice/local/whisper.ts`.

Why Rust for so little: the connection is the same code the desktop uses
(`pi-rpc`), not a re-implementation, and the pairing transport (connecting
without Tailscale, over TLS 1.3 with raw Ed25519 keys) lives there too.

### Dictation

![Dictation on the phone. Get a model: the Voice models page downloads it from huggingface.co on a tap, the app checks its size and SHA-256, unpacks it if it comes compressed, and keeps it out of backups. Dictate: the microphone, gentle-recorder, the voice engine (whisper.rn or gentle-tinyasr) and the draft in the composer all work on the phone; the recording is deleted and nothing is sent until you press Send](images/voice-dictation.svg)

| Part | Path | Owns |
| --- | --- | --- |
| Models | `src/voice/models/` | The catalogue (fixed revision, size and SHA-256 of each file), the recommendation, and the store that downloads, checks, selects and deletes. |
| Local dictation | `src/voice/local/` | One dictation from the mic to the text, and the one model kept in memory. |
| Recorder | `modules/gentle-recorder` | The WAV file, the voice levels, the phone's hardware and the models folder. |
| Engines | `src/voice/local/engines.ts` | One table by engine: whether the build has it, how it loads and what it is told of the language. `whisper.rn` (npm) runs the Whisper and Parakeet files, `modules/gentle-tinyasr` the TinyASR one. |

- The model loads while the person speaks. The text comes after the
  recording stops.
- The recording is deleted once transcribed, and on a cancel or a failure.
- The text goes into the draft, and Send waits until dictation ends.

What may leave the phone: [security](security.md#dictation).

### The app's own updates

| Part | Path | Owns |
| --- | --- | --- |
| Which build this is | `src/updates/appBuild.ts`, `modules/gentle-update` | Whether Android says it is signed with the release key. Without that there are no checks. |
| The release | `src/updates/appRelease.ts` | Asking GitHub and accepting only a release with an APK for this phone; the APK's name. |
| The state | `src/updates/appUpdates.ts` | The day's limit, one check at a time, the switch, Skip this version and Later. One for the app (`app.ts`), started by the shell. |
| The installer | `src/updates/installer.ts` | `AppInstaller`: the steps from Download to Android's dialog, one per app, so a download goes on whatever the screen shows. It asks for the permission, and saves the chats' work before the dialog. |
| Download and checks | `modules/gentle-update` (`Release`, `Route`, `Download`, `Apk`, `Updater`) | The address, the allowed hosts, the size and SHA-256, and why an APK is refused. Plain Kotlin, unit tested. |
| Android's side | `modules/gentle-update` (`HttpsWeb`, `Packages`, `InstallSessions`) | The connection, reading the APK's certificates, and the `PackageInstaller` session with its answer. |
| The notice | `src/updates/AppUpdateNotice.tsx`, `AppUpdateCard.tsx` | When it may show, and the card it shares with Settings › Updates. |

The module installs through a `PackageInstaller` session and not by opening
the file: a session tells the app how it ended (cancelled, blocked, conflict,
no space), takes a copy of the checked bytes and needs no file provider.

What is asked, sent and accepted: [security](security.md#the-apps-own-updates).

### The Android live update

![The Android live update: session lists and Web Push messages become stored entries, shown as a promoted notification with a pill and a card and as the home-screen widget; an entry leaves when its session is no longer active, 15 minutes after finishing or out of reach, or 3 hours without an update](images/live-update.svg)

The running app (`src/notifications/live`) and Web Push both write to one
store in `gentle-unifiedpush`. The notification and the widget are drawn
from it, so both work with the app closed.

- Two or more ongoing sessions share one notification. Its card on Android
  16 is about the one that needs you first, and its bar has a segment per
  session in its state's colour. The app sends those colours with the labels.
- After a start, the app compares the stored entries with each machine's
  session list. It ends an entry only once that list has arrived and the
  session is not active in it.
- An ongoing entry also ends after 15 minutes out of reach, when its machine
  is removed, or 3 hours after its last update. A finished one stays 15
  minutes.
- While a session is active, and 15 minutes after the last one (none after one
  that was out of reach that long), a foreground service keeps the process and
  its connections running in the background.
  `live/background.ts` asks for it to start, and to end when the person
  switches it off; the module decides the end of the 15 minutes. The card is the service's notification, in one fixed place that push updates
  too ([how](../modules/gentle-unifiedpush/README.md)).
- React Native pauses timers in the background. The connections and the live
  updates use `relay/wakingClock.ts`, which the module wakes; every other
  timer stays paused, and the screens stop following the session lists
  (`state/inFront.ts`) until the app is back.
- In the background the conversations are detached, so the plan and the open
  question come from the session list (`live/listed.ts`).

### A chat's work under way

One module, `src/conversation/chatWork.ts`, owns what a person wrote, attached
or said in a chat until its machine has it. `chats.chat(key)` gives that
chat's `ChatWork`; the parts below use it, and none of them builds a key,
keeps a second draft or decides alone what happens on leaving.

| Uses it | For |
| --- | --- |
| Composer and conversation screen (`conversation/ui`) | Showing and changing the draft, sending it, entering and leaving. |
| Queued messages (`conversation/queue.ts`, `usePromptQueue`) | Giving back what an edit or a stop takes out of the queue. |
| Command center (`center/talk.ts`) | The same draft, its images and files included, without its chat open; what it sends is kept aside until it is known. |
| Dictation (`voice/dictations.ts`) | Writing the words of a dictation whose chat was left. |
| Camera (`conversation/ui/images.ts`) | A photo recovered after Android closed the app. |
| Shell (`shell/`, `screens/NewSessionScreen.tsx`) | The first message of a new session, why a `/reload` failed. |

`drafts.ts` (what is stored, and what an answer takes out of a text) and
`picks.ts` (what is still being read) are its internals.

### The Command center's two compositions

`src/center/CommandCenter.tsx` measures its own width and draws one of two
compositions. Both show the same map and use the same `Talk`
(`center/talk.ts`): who is chosen, what is written and what is sent.

`Talk`, without React, is the one owner of who is being talked to: who is
chosen, whether that is in a sheet and who the field goes back to when that
one is left, the question being read, what each touch does, what is sent and
what is said of it. `CommandCenter` draws that and reports touches; `Shell`
gives it once how to reach the machines (`reach(fleet)`), and tells it the
machines and whether the Center is shown.

| Call | For |
| --- | --- |
| `open(session, subagent, inSheet)` | A row, a card or a subagent. On the phone, its sheet, over whoever the field had; pressed in a sheet, that sheet goes to it. In a wide window, the panel, and the one already there is left. |
| `choose(session)` | Someone else in the same place: the field, the panel or the open sheet; the one already there stays as it is. `choose(null)` leaves them, which closes an open sheet and gives the field back to who it had. |
| `close()` | Closing the sheet, if there is one. |
| `pick(session or place)` | A recipient from “To …”. On the phone the field has it, one that needs the person opens, and the one it already had is left. A place is a new session, with no sheet. |
| `later(session)` | Later: leaves it, with Undo. |
| `answer(asked, payload)`, `answerWith(asked)`, `send(to)` | An option or yes and no, the written words as the answer, and a message. Each takes who it was drawn for, and goes only if that is who is chosen now: else nothing is sent and the text stays. |
| `drawnOn(screen)` | Which screen draws it and whether it is wide. Made wide, a sheet goes to the panel and who was under it is kept: the field goes back to them when the panel is left, and the sheet is over them again once narrow. The same screen made narrow puts any other panel in a sheet over a new session; another one (Android made it again) finds the sheet as it was. While the Center is hidden no sheet opens: the field has who it had. |
| `follow(machines, shown)` | Sessions that closed, and leaving the Center, which closes the sheet and gives the field back, as closing it does. What was written for a session that closes goes to the new session's field, whether that session is chosen, was left with its text or had it stored before the app restarted (`ChatWorks.keptFor`): the note is said there, at once or when that field is next shown. |
| `fieldsOf(state, sessions)` | Who each field writes to. That one value gives a field its name, its draft and where it sends; a sheet whose session isn't listed yet isn't drawn, and the field at the bottom names that session. |
| `askedOf(state, sessions, whole)` | The question on screen: who it belongs to, its standing (current, going, answered, next, passing, away, changed, gone) and whether the field answers it. Or that there is one the person hasn't opened. |

The list of recipients and "What they said" being open stay in
`CommandCenter`: they change nobody's recipient. So does whether a press was
meant for what is drawn (`press.ts`, and what it holds still under a finger):
only the screen knows what was under the finger, and it hands `Talk` who that
was. The way the panel comes in (`turn.ts`) and the folder offered for a new
session (`placeFor` in `rules.ts`) are pure functions it draws from.

| Part | Path | Owns |
| --- | --- | --- |
| On a phone (under 880 dp) | `src/center/phone/` | `PhoneCenter.tsx`: the five counts, who needs you, the map, and the field at the bottom; a session opens in a sheet (`CenterSheet.tsx`). |
| In a wide window | `src/center/MachineMap.tsx`, `Panel.tsx` | The map in columns, with the chosen session and the field in a panel beside it. |
| The map, for both | `src/center/map/` | Where everything goes (`mapLayout.ts`, no React; `useMapLayout.ts`), what draws it and its motion (`CenterMap.tsx`, `MapCard.tsx`, `Arrows.tsx`, `Lights.tsx`), its search, and the groups its cards are dimmed by. |
| What moves on it | `src/center/live/` | The messages between sessions as they come (`letters.ts`), what is shown of them on the map and for how long (`traffic.ts`), the title bar button's flash (`flashes.ts`), the way each arrow takes (`ways.ts`), and the map's own moves (`moves.ts`, `stage.ts`). |

`phone/` and `MachineMap.tsx` import `map/`, and `map/` imports `live/`, never
the other way round. What a laid out map is (its types, and the measures and
keys that both the layout and the arrows need) is in `src/center/mapShape.ts`,
which any of them takes. `src/__tests__/centerFolders.test.ts` follows the
imports to keep it so, and finds no file of `src/center` that comes back to
itself.

One `Letters` follows what the sessions write to each other: `follow(fleet)` and
`wrote(…)` feed it, and it alone remembers what was already told. Two read-outs
show it, and neither changes what the other shows:

| Read-out | Runs while | Shows |
| --- | --- | --- |
| The map's: `snapshot`, `look`, `watch(seen, under)` | The Center is in sight | Lights, arrows, the last line and "What they said". What the person sent from a sheet is lit as it closes. |
| The button's: `flashes.snapshot`, `flashes.watch(on)` | The title bar is in sight, over a chat too, and motion isn't reduced | One flash at a time, once for a message. |

What was told out of a read-out's sight, or in the first list of a connection,
lights nothing in it later. Out of sight a read-out has no timer.

The shell takes three files of `src/center`: `context.ts` (its stores),
`onScreen.ts` (whether it is in sight) and `beacon.ts`, which has all that the
title bar's button and the sidebar's row tell: the border's group and motion,
the number, the words and the flash. `CenterButton.tsx` and `CenterEntry.tsx`
draw it. `src/shell/__tests__/centerImports.test.ts` keeps it so.

### The keyboard's one state

`src/ui/keyboard.ts` (`useKeyboardLift`) keeps one state of the soft keyboard
for the whole app and listens once to React Native's keyboard events and to the
app going away and coming back, however many views ask. `keyboardModel.ts` is
that state and its transitions, without React: whether what React Native
remembers of a keyboard can be trusted in this screen, which screen this is,
and how each view that asks stands, since two views can differ over the same
keyboard (one saw it show, the other came later). As a view begins to listen it
takes what changed since it was first drawn:

| State | When | What it lifts by |
| --- | --- | --- |
| up | It shows here, was up when the screen came, or is up on return from the background | What it covers of the view; animated, Reanimated's frame |
| down | It showed here and hid | Nothing; animated, Reanimated draws the way down |
| left over | None has shown here since the screen came | Nothing, whatever Reanimated still holds as open from the last screen |
| away | The app is in the background, or came back without a keyboard | Nothing, until one shows |

Both answers come from that state: a number (`lift`, `up`) and an animated
style (`animate`). Where Reanimated reports no height, as on an iPad, the
animated one uses the measured cover too.

Android may make the whole screen again without saying that the keyboard went.
Until a keyboard shows in the new screen, what React Native still says of one is
not taken; and from the second screen on, Reanimated's frame is not taken either
until it moves, which is noted and read on the UI thread.

`App.tsx` calls `screenBegins()` as it is made, and that is all it knows of the
keyboard. The views can't find it out by themselves: they may come long after
the screen, and a keyboard that showed before the first of them would be taken
for one of the screen before.

### Changing the profiles

One module without React, `src/profiles/profilesWork.ts`, owns what the
Profiles screen writes: what was read of each store and its revision, one
change at a time from start to end, the unsaved edits, the rereads after a
conflict or an unknown outcome, whether a rename or a delete whose answer was
lost did land, the writes that follow them, and what is said of each.
`ProfilesEditor.tsx` draws its state and its questions, and tells it what the person chose:

| Call | For |
| --- | --- |
| `open(place)` | Reading the stores and the session's binding. |
| `edit(change)` | Changing the unsaved edits. |
| `run(operation)` | Everything that writes, and what saves or checks first. One that needs an answer asks a question; running that question goes on with it. |
| `leave(to)` | Going to another profile, screen or machine: it asks first while there are unsaved edits. |
| `say(text, tone)` | What the editor itself has to say, on the same line. |

The document rules are `document.ts` and `transfer.ts`; `refusals.ts` says why
a write was not made. The guard of each write and the one lock are
`StoreWriter`'s (`src/settings/desktopConfig.ts`): `begin()` gives the
operation that may write until its `end()`, its follow-ups included, or nothing
while another one is under way; `write()` alone is an operation of one write.
Once ended, an operation writes nothing more and can't free the lock again.
Each screen has its own `StoreWriter`: the lock of Profiles and the one of the
persona in Settings don't know of each other, and between them it is the
revision of each store that refuses a write made over a change.

## The bridge contract

Rust side (UniFFI-exported, names in Rust form):

| Call | Behavior |
| --- | --- |
| `connect_tailnet(host, port, listener) -> RelayConnection` | Returns at once; dials on its own thread. |
| `RelayListener.on_connected(hello_json)` | The connection is up; the argument is the server's `hello`. |
| `RelayListener.on_message(message_json)` | Each message, in the order it came. |
| `RelayListener.on_closed(reason)` | Exactly once, last; also when the dial fails. |
| `RelayConnection.send(message_json)` | Never waits for the peer. Fails (`RelayError`) on text that is not a JSON object, before the connection is up, and after `close`. |
| `RelayConnection.close()` | What was already sent goes out first; closing again does nothing. |
| `default_tailnet_port()` | The server's default port (47471). |
| `RelayListener.on_pairing_code(code)` | Pairing only: the six digits the host's owner confirms. |
| `parse_pairing_link(link) -> PairingTarget` | Where a `gentle-shell://pair?…` link points, without its code. |
| `pair_host(link, device_name, identity_dir, listener) -> RelayConnection` | Spends the link's code, reports the code to show, then connects. |
| `connect_paired(host, port, fingerprint, identity_dir, listener) -> RelayConnection` | Reaches a host paired before, accepting only the pinned key. |
| `device_identity(identity_dir) -> DeviceIdentity` | The device's public key and fingerprint; the private key never crosses the bridge. |

TypeScript side, `src/relay/transport.ts`: the same shape with
objects instead of JSON text (`RelayTransport.connectTailnet`,
`RelayListener.onConnected/onMessage/onClosed`,
`RelayConnection.send/close`). The UI runs against a fake transport in tests.

After changing the exported Rust API, run `pnpm rust:android` (`pnpm ubrn:android` in the module)
and commit the regenerated files.

## The relay client

The relay speaks one JSON object per line. The app reads the messages
`crates/pi-rpc/src/remote/relay.rs` documents in the pinned commit.

| Request | Answer, matched by |
| --- | --- |
| `list` | `sessions`, by `id` |
| `open` | `opened`, by `id` |
| `browse` | `folder`, by `id` |
| `request`, `desktop` | `response`, by `id` |
| `attach` | `snapshot`, then `event` messages, by `session` |
| `detach` | `detached`, by `session` |
| remote tools: `terminal_*`, `exec`, `fs_list`, `fs_read`, `engram`, `bot_*`, `machines` | their answers by `id` (`machines` by type) |
| anything | `error`, by `id` or `session` |

A remote tool is sent only when the connection's `hello` offers it;
otherwise the call is refused locally and nothing is sent.

Connection states: `connecting`, `connected`, `unreachable`, `refused`,
`closed`. A machine is tried again for as long as the app runs: 5 s after it
is lost or fails, then 10, 20 and 30 s while it keeps failing. It is
tried at once when the app comes back to the front, one of its chats is
opened, or another machine connects.

```mermaid
sequenceDiagram
  participant App as RelayClient (TypeScript)
  participant Core as Rust core (ffi)
  participant Server as gentle-shell-server
  App->>Core: connectTailnet(host, port, listener)
  Core->>Server: dial over the tailnet, hello
  Server-->>Core: hello (protocol version, capabilities)
  Core-->>App: onConnected(hello)
  App->>Core: send list (id 1)
  Core->>Server: list
  Server-->>Core: sessions (id 1)
  Core-->>App: onMessage(sessions)
  App->>Core: send attach (session)
  Core->>Server: attach
  Server-->>Core: snapshot, then events
  Core-->>App: onMessage(snapshot), onMessage(event)
```

### From a prompt to a generated card

![Message flow: a prompt goes through the Rust core and the relay to the agent; events stream back; a gentle_ui call becomes a native card; an edit goes back as /gentle-ui:event and the agent answers with a new version](images/message-flow.svg)

A prompt is a `request` whose command is `prompt`. While the session is
attached, the agent's work arrives as `event` messages. A `gentle_ui` call
carries a surface spec that `src/genui` draws as a native card; an edit on
the card is sent as the `/gentle-ui:event` extension command (it runs at
once, even while the agent works), and the extension answers with
`gentle-ui.outcome`, usually followed by a new version of the surface
([`src/conversation/README.md`](../src/conversation/README.md#generative-ui)).

A server on another relay protocol version refuses the client
(`refused`); see [moving the `pi-rpc` pin](development.md#moving-the-pi-rpc-pin).

## Machines and hosts

`src/machines` keeps the persisted machine list and the `Fleet`, one relay
client per machine. When a machine's `hello` says it is a host, the fleet
asks it for `machines` on every connect and follows the changes it sends.
Entries the phone can reach over the tailnet join the list marked "via
&lt;host&gt;"; a machine added by hand at the same address wins; the rest are
listed as not reachable from this phone, with the reason; removing the host
removes its machines.

## Where each feature lives

All paths are under `src`.

| Feature | Folder |
| --- | --- |
| Frame: title bar, tab strip, drawers, palette, notices, Back | `shell/` (`Shell.tsx`, `TopBar.tsx`, `TabStrip.tsx`, `Drawer.tsx`, `PaletteSheet.tsx`, `back.ts`), `state/tabs.ts` |
| Wide layout: docked sidebars, compact sidebar rail, activity rail, layout and workspace menus, floating terminal, shortcuts | `shell/` (`layout.ts`, `Docked.tsx`, `CompactSidebar.tsx`, `ActivityRail.tsx`, `LayoutMenu.tsx`, `WorkspaceMenu.tsx`, `SidebarMenus.tsx`, `FloatingTerminal.tsx`, `keys.ts`) |
| Command center (no tab open): one field for every session, who needs you and their questions answered in place, a box per machine; what the chosen session was last asked, did and said, its tasks and its subagents; Later and finished unseen | `center/` ([its two compositions](#the-command-centers-two-compositions)), framed by `home/` (Terminal, Add a machine) |
| Sheets drawn at the app root, above drawers (one host, a stack; Back closes the top one) | `ui/SheetHost.tsx`, `ui/BottomSheet.tsx` |
| How much of a view the soft keyboard covers (`useKeyboardLift`) | `ui/keyboard.ts` ([its state](#the-keyboards-one-state)) |
| Screens: session, new session, Settings, machines, usage | `screens/` |
| Conversation: transcript model, composer, questions, queued prompts (`PromptQueue`) | `conversation/` (`queue.ts`) |
| One session followed over the relay | `conversation/session.ts`; inside it, the history read back (`paging.ts`) and what waits for the machine's answer (`requests.ts`) |
| A chat's work under way: its key, its draft, what is on its way, what comes back, the hand-over when it is left | `conversation/chatWork.ts` ([rules](../src/conversation/README.md#a-chats-work-under-way)) |
| Dictation (a downloaded voice model, on the phone) | `voice/` (`models/`, `local/`) |
| Markdown | `markdown/` |
| Session controls: model, effort, context, profiles, helpers, jobs, changes, plan | `controls/` |
| Generative UI (`gentle_ui` kinds) | `genui/` |
| Terminal (xterm.js in a WebView) | `terminal/` |
| Files (read-only) | `files/` |
| Git through `exec` (read-only) | `git/` |
| Bots | `bots/` |
| Memory (Engram, read-only) | `memory/` |
| Machines, hosts, addresses | `machines/` |
| Session grouping and status words | `inbox/` |
| Theme tokens, the seven themes, motion | `theme/` |
| Animated backdrops | `scenes/` |
| Finding machines: QR codes, pairing and add links | `discovery/` |
| In-app browser and agent pages | `browser/` |
| Music player (remote control) | `music/` |
| Notifications (local, ntfy), UnifiedPush registration, Android live updates and their answers | `notifications/` (`push/`, `live/`, `answers.ts`) |
| iOS Live Activity driver | `liveActivity/` |
| Profiles, providers, sessions browser, usage | `profiles/` (its writes: [`profilesWork.ts`](#changing-the-profiles)), `providers/`, `sessions/`, `usage/` |
| Agents dock | `agents/` |
| Water reminder | `hydration/` |
| Updates: the app's own, and Gentle Shell, Pi and Engram on a machine | `updates/`, shown by `settings/` |
| Languages (English, Spanish) | `i18n/` |
| Shared components (sheets, buttons, the sandboxed HTML view) | `ui/` |
| Test helpers, never shipped | `testing/` ([below](#test-helpers)) |

Each folder's detail, and every known difference from the desktop, is in
[`docs/app.md`](app.md).

## Testing

| Layer | How |
| --- | --- |
| Rust core | `cargo test --workspace`: host tests against a loopback fake relay. |
| App | `pnpm test` (Jest, jest-expo): the relay client, rules and screens against the in-memory demo relay (`src/relay/fakeTransport.ts`). |
| Android modules | Kotlin unit tests of `gentle-unifiedpush` (Web Push decryption, live-update model), `gentle-widget` (widget model), `gentle-recorder` (recording, model files) and `gentle-update` (download, the refusals of an APK), run by Gradle ([development](development.md#tests)). |
| On a device | The device check in [`development.md`](development.md#the-device-check). |

### Test helpers

What only tests use lives in `src/testing`: what several features share at its
top (`relayHarness.ts`, `fakeClock.ts`), and the rest in a folder named as the
one it helps to test (`testing/shell/testShell.tsx` for `shell/`). The demo
relay's fakes (`src/relay/fake*.ts`) are not test helpers: the app ships them.

Two checks keep it so:

- The lint rule `local/no-test-helpers` (`eslint.config.js`) refuses an import
  of `src/testing` or of a test file from the app's code.
- `src/__tests__/shippedFiles.test.ts` follows the imports from `index.ts`: it
  must reach no test helper, and must reach every other file of `src`, so a
  helper left in an app folder fails.
