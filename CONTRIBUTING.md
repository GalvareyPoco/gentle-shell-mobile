# Contributing

Thanks for helping. These rules keep work from overlapping and make it clear
which pull requests are ready. Read [`docs/development.md`](docs/development.md)
before your first PR: it covers the toolchain, the builds and the tests.

## Before you start an issue

- **Check it isn't assigned.** Someone under "Assignees" is already on it.
- **Say you're taking it** in a comment, so a maintainer can assign it.
- **Can't continue?** Say so, and the issue is free again.
- **Something without an issue?** Open one first and describe what you
  propose, especially for a new feature or a design change, so we agree on
  it before you spend time.
- **Security problem?** Don't open an issue: see [SECURITY.md](SECURITY.md).

## Opening your pull request

- **Open it as a Draft** while you're still working.
- **Link the issue** with `Closes #123` in the description.
- **Mark it "Ready for review"** only when:
  - [ ] In `modules/gentle-shell-mobile-relay/rust`:
        `mise exec -- cargo fmt --all` is applied and
        `mise exec -- cargo clippy --workspace --all-targets -- -D warnings` passes.
  - [ ] `mise exec -- cargo test --workspace` passes there too
        (`pnpm rust:check` runs `cargo check` from the root).
  - [ ] From the repository root: `pnpm test`, `pnpm typecheck` and
        `pnpm lint` pass.
  - [ ] You ran it on a device, emulator or simulator and did the
        [device check](docs/development.md#the-device-check).
  - [ ] Visual changes have screenshots from a demo setup (no real
        hostnames, tailnet names, IPs, folders or session titles).
  - [ ] The PR says which platforms you tried (Android, iOS, iPadOS).

## What a PR's state means

| State | Meaning |
| --- | --- |
| Draft | In progress; not reviewed yet. |
| Ready for review | Ready for anyone to review. |
| Changes requested | Comments to address; reply in the PR when they're done. |
| Needs testing on Android / iOS | The code is fine; someone with that platform has to try it. |
| Approved | A maintainer merges it. |

## Project rules

- **The desktop is the reference.** Screens, motion and behavior follow
  Gentle Shell Desktop adapted to a phone
  ([`docs/design/desktop-look.md`](docs/design/desktop-look.md)), not the
  server's phone web client.
- **Tests first for behavior.** A changed rule comes with its test changed
  first; tests run against the in-memory demo relay, not a real server.
- **A string the user reads ships translated.** Add every key to both
  `src/i18n/locales/en.json` and `es.json` in the same PR.
  Spanish text is neutral Spanish (tú forms, no voseo). Never translate agent
  output, commands or brand names.
- **The bridge is thin.** Rust owns the connection; TypeScript owns the
  protocol. After changing the exported Rust API, regenerate the bindings
  (`pnpm rust:android`, `pnpm rust:ios`) and commit them.
- **One PR, one topic.** A bug found along the way goes in its own PR;
  refactors don't change behavior.
- **Security-sensitive paths** (`patches/`, WebViews, `exec`
  argv builders, pairing, `Cargo.*`, native modules, config plugins) need a
  maintainer's review; see [`docs/security.md`](docs/security.md).
- **Keep private data out.** No real hostnames, tailnet names, IPs, emails,
  device names or tokens in code, tests, docs or screenshots; use
  `<host>.<tailnet>.ts.net`, `100.64.0.1` and similar placeholders.
