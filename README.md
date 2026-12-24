<a id="top"></a>

<p align="center">
  <img src="docs/images/header.png" width="100%" alt="Gentle Shell Mobile. Your coding agents, in your pocket. A native iOS and Android app for the agents, terminals and files that Gentle Shell runs on your own machines.">
</p>

<h1 align="center">gentle-shell-mobile</h1>

<p align="center">
  <img src="https://img.shields.io/badge/status-heavily%20in%20development-F2B86D?style=for-the-badge&labelColor=1A1218" alt="Status: heavily in development">
  <img src="https://img.shields.io/badge/Android%20·%20iOS%20·%20iPadOS-A9C7EE?style=for-the-badge&labelColor=1A1218" alt="Android, iOS and iPadOS">
  <img src="https://img.shields.io/badge/Expo%20·%20React%20Native%20·%20Rust-B4E7C7?style=for-the-badge&labelColor=1A1218" alt="Expo, React Native and Rust">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-D7A0B8?style=for-the-badge&labelColor=1A1218" alt="MIT license"></a>
</p>

<p align="center">
  <strong>
    <a href="#features">Features</a>
    &nbsp;·&nbsp;
    <a href="#get-started">Get started</a>
    &nbsp;·&nbsp;
    <a href="#how-it-works">How it works</a>
    &nbsp;·&nbsp;
    <a href="#screenshots">Screenshots</a>
    &nbsp;·&nbsp;
    <a href="#security">Security</a>
    &nbsp;·&nbsp;
    <a href="docs/README.md">Docs</a>
  </strong>
</p>

Your agents keep working on your computer while you are away from it.
`gentle-shell-mobile` lets you follow them, answer them and steer them from a
phone or a tablet: a real native app (Expo + React Native on a Rust
connection core), not a web page. It connects straight to
`gentle-shell-server`, the headless server that
[Gentle Shell Desktop](https://github.com/Gentleman-Programming/gentle-shell-gpui)
already runs on your machines, over your Tailscale tailnet or a paired TLS
link, and brings the desktop's screens, motion and behavior to a smaller
screen.

> [!WARNING]
> **Heavily in development.** The app works day to day, but a lot of
> optimisation and organisation is still missing, and things change
> without notice (screens, settings, storage, even how you connect). It is
> not ready for production use yet. Build it, try it, and expect rough
> edges.

> [!IMPORTANT]
> **An independent companion app, not an official Gentle Shell product.**
> This client connects to `gentle-shell-server`, which its authors do not
> maintain; it is not made, endorsed or reviewed by the Gentle Shell project.
> The gentle-shell™ and gentle-pi™ names and their logos are trademarks of
> Alan Buscaglia, and the MIT License on the code does not permit implying
> endorsement or official affiliation (see Gentle Shell's
> [TRADEMARKS.md](https://github.com/Gentleman-Programming/gentle-shell/blob/main/TRADEMARKS.md)).

## Features

### Talk to your agents

- **Live conversations.** Sessions grouped by workspace and state, a
  streaming transcript (markdown, code, thinking, tool steps, images),
  send, stop and queue prompts, answer questions and approvals, `/`
  commands and `!command` lines.
- **Generated-UI cards.** When an agent draws with `gentle_ui` (forms,
  charts, boards, diagrams, timelines, reviews…), the card is a native
  component you can edit; your change goes straight back to the agent.
- **Voice dictation.** Dictate prompts with the phone's own recognizer,
  on-device first, or with a voice model you download and run on the
  phone; nothing is sent until you press Send.
- **Session controls.** Model, effort, context with Compact, cost and usage,
  profiles, providers, background jobs, changes and the agent's plan.

### Work on the machine

- **Terminal.** A real terminal (xterm.js) on the remote machine, with Nerd
  Font glyphs and link confirmation.
- **Files and Git.** Browse the project tree, read files, see status, diffs,
  branches and history (read-only).
- **More remote tools.** Bots, Engram memory, an in-app browser for the pages
  your agent opens, and a remote control for the machine's music player.

### Stay in the loop

- **Live notifications.** Local notifications while connected, ntfy through
  the machine, Web Push over UnifiedPush on Android with the app closed.
- **Android live update and widget.** One ongoing notification for every
  working agent, with Approve / Deny / Answer when one needs you, and a
  home-screen widget.
- **iOS Live Activity.** The working sessions on the Lock Screen and in the
  Dynamic Island.
- **Updates page.** See the machine's Gentle Shell, Pi and Engram versions,
  and update them after a confirmation.

### Feels like the desktop

- **Themes and animated scenes.** The desktop's seven themes, animated
  backdrops, glass panels, appearance settings and an app icon per theme.
- **Tablet and iPad wide layout.** Docked sidebars as cards, a compact
  sidebar rail, a floating terminal and hardware-keyboard shortcuts.
- **Palette.** One search for commands, workspaces, tabs, files and
  branches.
- **Many machines.** Add a host by address, QR code or pairing link; every
  machine on its list that the phone can reach joins and stays in sync.
- **English and Spanish.**

Every screen in detail, and every difference from the desktop:
[`docs/app.md`](docs/app.md).

<p align="right"><a href="#top">Back to top ↑</a></p>

## Get started

### What you need

| Where | You need |
| --- | --- |
| **Your machine** | Gentle Shell Desktop, or `gentle-shell-server` alone ([gentle-shell-gpui](https://github.com/Gentleman-Programming/gentle-shell-gpui)). |
| **Your phone or tablet** | Tailscale signed in as the machine's owner, or a pairing link from the desktop (no Tailscale needed). Optional on Android: a UnifiedPush distributor, such as the ntfy app, for push with the app closed. |
| **To build** | [mise](https://mise.jdx.dev) (pins Rust with its targets, and Node), pnpm, and the platform tools: the Android SDK with NDK 27.1.12297006 and JDK 17 or 21; or, for iOS, a Mac with Xcode and CocoaPods. |

### Build and run

From a fresh clone (the repository root is the Expo app):

```bash
git clone https://github.com/GalvareyPoco/gentle-shell-mobile.git
cd gentle-shell-mobile
mise trust && mise install      # Rust with its Android and iOS targets, and Node
npm install -g pnpm             # or your package manager; pnpm then switches to
                                # the version in package.json's packageManager
pnpm install
pnpm android                    # builds the Rust module for Android, then runs the app
pnpm ios                        # on a Mac: builds the Rust module for iOS, then runs the app
```

`pnpm android` and `pnpm ios` build the Rust core first, then hand over to
`expo run`, which installs a development build and starts Metro. On a real
iPhone or iPad, pick your signing team in Xcode once. Every script, release
signing and the tests: [`docs/development.md`](docs/development.md).

### Connect to your machine

1. **On the machine**, open Gentle Shell Desktop › Configuration › Remote
   access and turn on **Reachable from the tailnet**, or create a
   **pairing link** there.
2. **In the app**, open the left sidebar › **Machines** › **+**.
3. Pick one:

| How | Steps |
| --- | --- |
| **Tailscale** | Type `<host>.<tailnet>.ts.net`, `tailscale://<host>`, a Tailscale IP such as `100.64.0.1`, or `<host>:<port>` (default port 47471). |
| **QR code** | **Scan a QR code** and point the camera at the desktop's Remote access screen. |
| **TLS pairing (no Tailscale)** | Scan or paste the desktop's `gentle-shell://pair?…` link, then confirm the six digits on the machine. The app pins the machine's key. |

Adding a host brings in every machine on its list that the phone can reach.

<p align="right"><a href="#top">Back to top ↑</a></p>

## How it works

<p align="center">
  <img src="docs/images/architecture-overview.svg" alt="System overview: the app's React Native UI and Rust core connect over Tailscale or TLS pairing to gentle-shell-server, which runs the Pi agents; notifications arrive locally, through ntfy or Web Push, and as an iOS Live Activity" width="100%">
</p>

The app keeps one connection per machine. Rust owns the connection
(dialing, the `hello` exchange, framing, keepalive, pairing), reusing
`pi-rpc`, the desktop's own connection code. TypeScript owns the protocol
and everything you see. They meet through a UniFFI Turbo Module, one JSON
object at a time.

<p align="center">
  <img src="docs/images/message-flow.svg" alt="Message flow: a prompt goes through the Rust core and the relay to the agent; events stream back; a gentle_ui call becomes a native card; an edit goes back as /gentle-ui:event and the agent answers with a new version" width="100%">
</p>

1. **You ask.** The prompt goes out as a relay `request` over Tailscale or TLS.
2. **The agent works, live.** While the session is attached, every event
   streams back and the transcript updates as it happens.
3. **It draws a card.** A `gentle_ui` call arrives as a surface spec and is
   drawn as a native component.
4. **Your edit goes back.** The change is sent as a `/gentle-ui:event`
   command; the agent answers with an outcome and a new version of the card.

<p align="center">
  <img src="docs/images/app-modules.svg" alt="Inside the app: screens and shell, features, machines and the relay client over a transport seam, and the native modules including the Rust relay core" width="100%">
</p>

| Path | What it is |
| --- | --- |
| `src/` | The app: shell, screens, features, the relay client ([architecture](docs/architecture.md)). |
| `modules/gentle-shell-mobile-relay/` | The Rust core as a Turbo Module; its Cargo workspace is in `rust/` (`ffi`, `core`). |
| `modules/gentle-*` | Other native modules: UnifiedPush and live updates, the Android widget, the iOS Live Activity, icons per theme, hardware keys. |
| `plugins/`, `patches/` | Expo config plugins and the `react-native-webview` security patch. |
| `docs/` | Architecture, development, security and design ([index](docs/README.md)). |

Every layer runs in tests against an in-memory demo relay, so you can work on
the app without a server.

<p align="right"><a href="#top">Back to top ↑</a></p>

## Screenshots

All screenshots come from the built-in demo data: no real machines, folders
or sessions.

### Phone

<p align="center">
  <img src="docs/images/screens/phone-conversation.png" alt="A conversation with a generated-UI card" width="24%">
  <img src="docs/images/screens/phone-terminal.png" alt="The terminal" width="24%">
  <img src="docs/images/screens/phone-files.png" alt="Files and Git" width="24%">
  <img src="docs/images/screens/phone-themes.png" alt="Themes and an animated scene" width="24%">
</p>

### iPad

<p align="center">
  <img src="docs/images/screens/ipad-wide-layout.png" alt="The wide layout with docked sidebars" width="49%">
  <img src="docs/images/screens/ipad-generated-ui.png" alt="A generated-UI card on the iPad" width="49%">
</p>

<p align="right"><a href="#top">Back to top ↑</a></p>

## Security

| Question | Answer |
| --- | --- |
| Who can connect? | The server decides: over Tailscale, the machine's owner; over pairing, devices the owner confirmed, with the machine's key pinned. |
| What can the app do? | What you can do through the server. It never runs commands on its own: Git runs as fixed read-only commands; the terminal and `!command` run only what you type. |
| Untrusted content? | Agent HTML, the terminal and the browser render in hardened WebViews; links open only after a confirmation. |
| What is stored? | The machine list, tabs, drafts and appearance; the pairing key in private storage, out of backups. No passwords or tokens. |

Found a vulnerability? Please report it privately: see
[SECURITY.md](SECURITY.md). The full picture is in
[`docs/security.md`](docs/security.md).

<p align="right"><a href="#top">Back to top ↑</a></p>

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before
opening an issue or a pull request, and
[`docs/development.md`](docs/development.md) for the toolchain and the
tests.

| Doc | For |
| --- | --- |
| [Documentation index](docs/README.md) | What to read for what you are doing. |
| [Architecture](docs/architecture.md) | The pieces, the bridge contract, the relay client. |
| [Development](docs/development.md) | Setup, scripts, builds, release signing, tests. |
| [Security](docs/security.md) | What the app may do, containment, residual risks. |
| [Design](docs/design/desktop-look.md) | The desktop look and how it adapts to a phone. |
| [App reference](docs/app.md) | Every screen and every difference from the desktop. |

### Compatibility

`pi-rpc` is pinned to a Gentle Shell Desktop commit, and the server refuses
a client on another relay protocol version.
[Moving the pin →](docs/development.md#moving-the-pi-rpc-pin)

## Acknowledgements

- **[Gentle Shell Desktop](https://github.com/Gentleman-Programming/gentle-shell-gpui)**
  and [Gentleman Programming](https://github.com/Gentleman-Programming): the
  server, the relay protocol and `pi-rpc`, the themes and the design this
  app follows.
- **[xterm.js](https://xtermjs.org)**, **[Nerd Fonts](https://www.nerdfonts.com)**,
  **[Expo](https://expo.dev)**, **[React Native](https://reactnative.dev)**,
  **[UniFFI](https://mozilla.github.io/uniffi-rs/)** and
  **[uniffi-bindgen-react-native](https://github.com/jhugman/uniffi-bindgen-react-native)**.

## License

[MIT](LICENSE). Third-party notices are listed in the app under
**Settings › About**; bundled fonts and their licenses are in
`assets/terminal/` (including the
[Nerd Fonts icon-set licenses](assets/terminal/README.nerd-fonts.md)),
and the themes' sources in `src/theme/themes/`.

> **Trademark notice:** The gentle-shell™ and gentle-pi™ names and associated
> logos are trademarks of Alan Buscaglia. The MIT License applies to the code;
> it does not permit implying endorsement or official affiliation. See Gentle
> Shell's [TRADEMARKS.md](https://github.com/Gentleman-Programming/gentle-shell/blob/main/TRADEMARKS.md).

## Star history

<a href="https://www.star-history.com/#GalvareyPoco/gentle-shell-mobile&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=GalvareyPoco/gentle-shell-mobile&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=GalvareyPoco/gentle-shell-mobile&type=Date" />
    <img alt="Star history of gentle-shell-mobile" src="https://api.star-history.com/svg?repos=GalvareyPoco/gentle-shell-mobile&type=Date" />
  </picture>
</a>

<p align="right"><a href="#top">Back to top ↑</a></p>
