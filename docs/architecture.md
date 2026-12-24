# Architecture

The app is a TypeScript client with a thin native connection. Rust owns the
connection; TypeScript owns the protocol and everything the person sees.

![System overview: the app's React Native UI and Rust core connect over Tailscale or TLS pairing to gentle-shell-server, which runs the Pi agents; notifications arrive locally, through ntfy or Web Push, and as an iOS Live Activity](images/architecture-overview.svg)

| Graphic | Shows |
| --- | --- |
| [System overview](images/architecture-overview.svg) | The app, the network paths (Tailscale or TLS pairing), the server and its agents, and the live-notification paths. |
| [Message flow](images/message-flow.svg) | One turn: a prompt out, events streamed back, a generated-UI card, and an edit going back as `/gentle-ui:event`. |
| [Inside the app](images/app-modules.svg) | The app's layers: shell, features, machines and the relay client, native modules. |

## The pieces

![Inside the app: screens and shell, features, machines and the relay client over a transport seam, and the native modules including the Rust relay core](images/app-modules.svg)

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
| `gentle-unifiedpush` | Android | The UnifiedPush registration, RFC 8291 Web Push decryption with the app closed, and the live updates: one ongoing notification for the working agents (promoted with a status chip on Android 16), its Approve / Deny / Answer actions, kept 15 min after the agents finish. |
| `gentle-widget` | Android | The home-screen widget, drawn from what the live updates keep; no network. |
| `gentle-recorder` | Android, iOS | Dictation's microphone: a 16 kHz mono WAV in the private cache with live levels, the microphone permission, the phone's memory and cores, and the no-backup folder of the voice models. |
| `gentle-live-activity` | iOS | The Live Activity and Dynamic Island through ActivityKit, updated by the running app (no push); inert unless the build has the extension ([README](../modules/gentle-live-activity/README.md)). |

Every module but the relay loads through one loader,
`modules/optionalNative.ts` (`loadOptionalNative`): a build
without the module, Jest and Expo Go get `null` instead of a crash, and the
feature says it is unavailable. The npm module `whisper.rn` (whisper.cpp,
which runs the voice models) is optional the same way, through
`src/voice/local/whisper.ts`.

Why Rust for so little: the connection is the same code the desktop uses
(`pi-rpc`), not a re-implementation, and the pairing transport (connecting
without Tailscale, over TLS 1.3 with raw Ed25519 keys) lives there too.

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
`closed`. As the desktop does, a machine is tried again every 5 s for as long
as the app runs.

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
| Home (no tab open): search, workspaces with recent sessions, Agent / Terminal | `home/` |
| Sheets drawn at the app root, above drawers (one host, a stack; Back closes the top one) | `ui/SheetHost.tsx`, `ui/BottomSheet.tsx` |
| How much of a view the soft keyboard covers (`useKeyboardLift`) | `ui/keyboard.ts` |
| Screens: session, new session, Settings, machines, usage | `screens/` |
| Conversation: transcript model, composer, questions, queued prompts (`PromptQueue`) | `conversation/` (`queue.ts`) |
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
| Profiles, providers, sessions browser, usage | `profiles/`, `providers/`, `sessions/`, `usage/` |
| Agents dock | `agents/` |
| Water reminder | `hydration/` |
| Languages (English, Spanish) | `i18n/` |
| Shared components (sheets, buttons, the sandboxed HTML view) | `ui/` |

Each folder's detail, and every known difference from the desktop, is in
[`docs/app.md`](app.md).

## Testing

| Layer | How |
| --- | --- |
| Rust core | `cargo test --workspace`: host tests against a loopback fake relay. |
| App | `pnpm test` (Jest, jest-expo): the relay client, rules and screens against the in-memory demo relay (`src/relay/fakeTransport.ts`). |
| Android modules | Kotlin unit tests of `gentle-unifiedpush` (Web Push decryption, live-update model) and `gentle-widget` (widget model), run by Gradle ([development](development.md#tests)). |
| On a device | The device check in [`development.md`](development.md#the-device-check). |
