# Bundled themes

`Gentleman-Cute.json`, `Gentleman-Sexy.json`, `Gentle.json`, `Studio.json`,
`Studio-Light.json`, `Clay.json` and `Clay-Light.json` are copied unchanged
from the Gentle Shell desktop app,
[Gentleman-Programming/gentle-shell-gpui](https://github.com/Gentleman-Programming/gentle-shell-gpui)
`crates/app/themes/` at commit `d67fc27307dcfb12e8bea329f18838e029b8e557`
(the commit they were copied from, kept as the measurement point; the
app's `pi-rpc` pin is `8cb2aa0`).

`examples/*.json` are the desktop's example themes that draw a built-in
scene (`crates/app/themes/examples/`, same commit), copied unchanged by
`scripts/scenes.generate.mjs` with their index `examples.generated.ts`, in
the order `crates/app/src/shared/themes.rs` `EXAMPLES` lists them. The
example with a picture (`gentle-panda-yozakura.json`) and the picture
(CC BY-SA 4.0) are not bundled. Their scenes are MIT (0toshigami), see
`src/scenes/LICENSE`.

That repository is under the MIT License (its README, "License"). Its
trademark notice applies: the gentle-shell™ and gentle-pi™ names and logos
are trademarks of Alan Buscaglia; the MIT License covers the code and does
not imply endorsement or affiliation.

`../palette.ts` derives the interface's roles from a file as the desktop
does (`crates/app/src/shared/themes.rs` `parse_pi_theme`,
`crates/app/src/shared/ui.rs` `Palette::new`); `../appearance.ts` applies
the chosen one before the app's modules are loaded.
