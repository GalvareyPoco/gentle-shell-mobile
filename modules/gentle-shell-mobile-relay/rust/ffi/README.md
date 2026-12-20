# gentle-shell-mobile-ffi

The Rust side of the app's native bridge: one `gentle-shell-server` relay
connection, exported to the mobile app with UniFFI (library
`gentle_shell_mobile`). Rust owns the connection; the app owns the protocol.

| File | Owns |
| --- | --- |
| `src/lib.rs` | `connect_tailnet`, `RelayConnection` (`send`, `close`), the `RelayListener` callbacks, `default_tailnet_port`. |
| `src/paired.rs` | Pairing without Tailscale: `parse_pairing_link`, `pair_host`, `connect_paired`, `device_identity`; the device key kept out of backups. |
| `src/magicdns.rs` | Resolving a MagicDNS name when the system resolver gives no tailnet address (asks `100.100.100.100`). |

```bash
mise exec -- cargo test -p gentle-shell-mobile-ffi    # loopback fake relay and pi-rpc's host
```

After changing the exported API, regenerate the bindings in
`modules/gentle-shell-mobile-relay` (`pnpm ubrn:android`,
`pnpm ubrn:ios`) and commit them. Contract and rules:
[`docs/architecture.md`](../../../../docs/architecture.md#the-bridge-contract).

`pi-rpc` is pinned to one Gentle Shell Desktop commit; see
[moving the pin](../../../../docs/development.md#moving-the-pi-rpc-pin).
