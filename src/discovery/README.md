# Finding a machine

Adding a machine without typing its address: scan the QR code the desktop
shows, paste the link, or open a `gentlemobile://add?…` link.

- `links.ts`: `parseMachineLink(text)`, pure: what a QR code, a pasted text
  or a link holds. It never follows, fetches or opens what it reads.
  `machineFromDeepLink(url)` reads the app's own link.
- `ScanMachineScreen.tsx`: the scanner (`expo-camera`), with a paste field.
  Props: `onFound({ host, port })` after the person confirms, `onClose()`,
  and `error` (why the last address couldn't be added; shown, the scanner
  stays open).
- `AddMachineScanner.tsx`: the `ScanMachine` stack screen: a confirmed
  address goes to the fleet's store (`MachineStore.add`, as
  `tailscale://host:port`); an address already in the list shows the
  store's message and the scanner stays open; added, it closes. Opened by
  "Scan a QR code" in Remote access, the drawer's "Add a machine" sheet and
  the palette.
- `DeepLinkAdd.tsx`: `gentlemobile://add?address=…` at startup and
  while running, always confirmed ("Add <host>?" with the full address)
  before it is added; any other link does nothing.

## What can and cannot be discovered

- **No search of the local network.** `gentle-shell-server` announces
  itself nowhere: no mDNS/Bonjour/zeroconf, SSDP or UDP broadcast exists in
  the desktop's or server's sources (desktop commit `d67fc27`, the measurement point of this check; a search of
  `crates/` and `Cargo.lock` for those names finds none). Its tailnet
  listener binds only this machine's Tailscale addresses
  (`crates/server/src/host.rs` `listen_on_tailnet`, from `tailscale status`'s
  `TailscaleIPs`), so a LAN scan would not find it even by probing ports.
- **No list of the tailnet's machines.** The peers are known to the
  Tailscale app on the phone; another Android app cannot read them (the
  Tailscale app exposes no local API to other apps). This is a platform fact
  not checked in code here, and nothing is built on it.
- **One scan is enough.** Adding the host adds every machine of the host's
  list the phone can reach (`src/machines/importHost.ts`), so scanning
  the host's tailnet QR code brings the rest.

## What the desktop shows as QR codes (Configuration › Remote access)

| On the desktop | Payload | Here |
| --- | --- | --- |
| Tailnet (while "Reachable from the tailnet" listens) | `tailscale://<machine>.<tailnet>.ts.net:47471` (`TailnetAddress::to_url`; the address alone, no credential) | a tailnet address: confirm, then add |
| Pair a device | `gentle-shell://pair?v=1&host=…&port=…&code=…&fp=SHA256:…` (pairing.rs) | read and checked as pairing.rs does, then paired after the person confirms (`Fleet.pair`): the phone shows the six digits its owner confirms on that machine, and the machine is saved as `paired` with its key's fingerprint pinned; the link is kept only until Pair or Cancel, a pasted one is cleared from the field, and the code is never shown |
| Phone access (the web client) | `https://<machine>.<tailnet>.ts.net/` (or `…:<port>/` when Serve is not on 443) | that machine's server at the default port 47471, saying it was the web address; the path is dropped |

Also accepted when pasted or scanned: `ts://host[:port]`, a bare
`<machine>.<tailnet>.ts.net[:port]`, and a bare Tailscale IPv4 address
`100.x.y.z[:port]` in 100.64.0.0/10 (what `tailscale ip -4` prints). A bare
word that is not a MagicDNS name or a Tailscale IPv4 address (`build-box`,
`192.168.1.20`), any other scheme (`javascript:`, `file:`, `intent:`, `http:`…), a
`ts.net` look-alike (`evil.ts.net.example.com`), userinfo, control or
invisible characters, or text over 2048 characters is unknown. Unknown text
is shown as a plain, printable excerpt of at most 80 characters; a
malformed pairing link is not shown at all, since it may carry a code.

## Deep links

`app.json` registers only the app's own scheme, `gentlemobile`:
`gentlemobile://add?address=<url-encoded address>` is read by
`machineFromDeepLink` through `parseMachineLink`, and only a tailnet address
is taken, so `add?address=100.64.0.1:47471` asks to add that machine
while `add?address=192.168.1.20:47471` does nothing. `tailscale://` belongs to the Tailscale app and `gentle-shell://`
to the desktop app, so neither is registered; a pairing link reaches the app
only by a scan or a paste.

## Camera permission

- Asked only when the scanner opens, under a line saying what it is for. The
  camera reads QR codes only (`barcodeTypes: ['qr']`); no frame is kept and
  what a code holds goes only through `parseMachineLink`.
- Refused: the screen says the camera is off, offers "Allow camera" while
  Android still lets the app ask, and "Open settings" otherwise. The paste
  field works with or without the camera.
- A code is handled once while it stays in view (the same text within 2.5 s
  is ignored, and nothing is read while a sheet is open).
- `expo-camera` has native code: the APK must be rebuilt. Its config
  plugin is set in `app.json` with `recordAudioAndroid: false` and
  `microphonePermission: false`, so it adds `android.permission.CAMERA`
  only.
