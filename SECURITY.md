# Security policy

## Reporting a vulnerability

Please don't open a public issue. Report it privately from the repository's
**Security** tab → **Report a vulnerability** (GitHub private vulnerability
reporting). Include what is affected, how to reproduce it and the build
(commit) you ran.

Only the latest release receives fixes. Private vulnerability reporting is
the only channel.

This applies too if you find a pull request, dependency or build that looks
malicious.

A problem in `gentle-shell-server` itself belongs to
[Gentle Shell Desktop](https://github.com/Gentleman-Programming/gentle-shell-gpui)
and its own security policy.

## Supported versions

The app is heavily in development. Fixes land on `main`, and only the
latest release gets them.

## What the app may do

See [`docs/security.md`](docs/security.md): who can connect, what the app
can do on a machine, how untrusted content is contained, and the known
residual risks.
