# Terminal page assets

The terminal screen draws with [xterm.js](https://github.com/xtermjs/xterm.js)
in a `react-native-webview`, bundled with the app (no CDN; it works offline).

- `xterm.generated.ts`: `@xterm/xterm` 6.0.0 (`lib/xterm.js`, `css/xterm.css`)
  and `@xterm/addon-fit` 0.11.0 (`lib/addon-fit.js`) as strings, which
  `src/terminal/page.ts` inlines into the page's HTML. Committed, so the app
  builds without regenerating it.
- `LICENSE.xterm`, `LICENSE.addon-fit`: their MIT licenses, kept with them.
- `SymbolsNerdFontMono-Regular.ttf`: the symbols-only font of
  [Nerd Fonts](https://github.com/ryanoasis/nerd-fonts) 3.5.1, taken from the
  official release asset
  `https://github.com/ryanoasis/nerd-fonts/releases/download/v3.5.1/NerdFontsSymbolsOnly.zip`
  (zip sha256 `fdca3682534f6f65e1ccb2345b0362ccf67d9b8eca7c8025330946e93e2473bc`,
  as listed in the release's `SHA-256.txt`; font sha256
  `fe471e538392f51910faab985fa8e192a39dd3426125edd15b71b3680df0e749`). It
  carries the Powerline and Nerd Font icons (Private Use Area) that prompts
  such as powerlevel10k draw with; the page lists it after the monospace
  font, so only glyphs the system font lacks come from it.
- `LICENSE.nerd-fonts` (MIT) and `README.nerd-fonts.md` (the release's
  readme, with the icon sets' upstream licenses: MIT, CC BY 4.0, Apache 2.0,
  OFL 1.1, and Font Logos listed as "unlicensed"), both from the same zip,
  kept with the font.
- `symbols.generated.ts`: that font as base64, which `src/terminal/page.ts`
  puts in an `@font-face` `data:` URL (the page's CSP allows `font-src data:`).
  About 3.5 MB: most of the page. Committed, like `xterm.generated.ts`.
- `generate.mjs`: writes the generated files and the xterm license files from
  `node_modules` and the committed font, after checking the font's sha256.
  Both xterm packages are pinned exactly in `package.json` (devDependencies:
  only this script reads them). To update xterm: bump both versions,
  `pnpm install`, then `node assets/terminal/generate.mjs` from the repository root,
  and commit the result. To update the font: see the comment in
  `generate.mjs`.
