# gentle-shell-mobile-core

A client for the `gentle-shell-server` session relay on `pi-rpc`, and
`gsm-probe`, a command-line check of the connection against a real server.

```bash
mise exec -- cargo run --bin gsm-probe -- <host>.<tailnet>.ts.net
mise exec -- cargo run --bin gsm-probe -- <host>.<tailnet>.ts.net --open /some/folder
```

Run it from a computer on the tailnet, signed in to Tailscale as the
server's owner. `--open` starts a real agent in that folder, sends it
nothing, and closes it.

```bash
mise exec -- cargo test -p gentle-shell-mobile-core
```

`pi-rpc` is pinned to the same commit as in `../ffi`; move both
together ([moving the pin](../../../../docs/development.md#moving-the-pi-rpc-pin)).
