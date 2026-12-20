// The terminal page: a thin HTML shell around xterm.js under a strict CSP; every decision
// (decoding, Ctrl, re-attach, links) stays in TypeScript.

import { SYMBOLS_FONT_BASE64, SYMBOLS_FONT_FAMILY } from '../../assets/terminal/symbols.generated';
import { FIT_JS, XTERM_CSS, XTERM_JS } from '../../assets/terminal/xterm.generated';
import { colors, type } from '../theme';
import { current } from '../theme/appearance';
import { cssFamily } from '../theme/fonts';
import { themed } from '../theme/store';
import { THEMES, themeNamed } from '../theme/themes';
import { ansiTable, xtermAnsi } from '../ui/ansi';

export interface PageTheme {
  background: string;
  foreground: string;
  cursor: string;
  selection: string;
  fontSize: number;
  fontFamily: string;
}

/** The page's colors and font as Appearance applies them. */
export function terminalTheme(): PageTheme {
  return {
    background: colors.well,
    foreground: colors.fg,
    cursor: colors.accent,
    selection: colors.selection,
    fontSize: type.terminal,
    fontFamily: cssFamily(type.terminalFamily),
  };
}

/** The applied theme's page colors and font, kept up to date (`themed`). */
export const TERMINAL_THEME: PageTheme = themed(terminalTheme);

/** The applied theme's 16 colors as the desktop's terminal reads them, read when a page is made. */
const ansi = () => xtermAnsi(ansiTable(themeNamed(current.theme) ?? THEMES[0]));

export const TERMINAL_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

const BRIDGE = `
(function () {
  var post = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  window.open = function () { return null; };
  var options = JSON.parse(document.getElementById('gn-options').textContent);
  // OSC 8 links of every scheme go to the app, which decides; none navigates here.
  options.linkHandler = {
    allowNonHttpProtocols: true,
    activate: function (event, uri) { post({ type: 'link', url: String(uri) }); }
  };
  var term = new Terminal(options);
  var fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(document.getElementById('t'));
  fit.fit();
  var appCursor = false;
  var modes = function () {
    var on = !!term.modes.applicationCursorKeysMode;
    if (on !== appCursor) { appCursor = on; post({ type: 'modes', applicationCursor: on }); }
  };
  window.__gn = function (m) {
    if (m.type === 'write') term.write(m.data, modes);
    else if (m.type === 'reset') term.reset();
    else if (m.type === 'focus') term.focus();
    else if (m.type === 'blur') term.blur();
  };
  term.onData(function (data) { post({ type: 'input', data: data }); });
  term.onResize(function (s) { post({ type: 'size', rows: s.rows, cols: s.cols }); });
  window.addEventListener('resize', function () { fit.fit(); });
  post({ type: 'ready', rows: term.rows, cols: term.cols });
})();
`;

/** The page's HTML, everything inline. */
export function terminalPage(theme: PageTheme = terminalTheme()): string {
  const options = {
    fontSize: theme.fontSize,
    fontFamily: `${theme.fontFamily}, "${SYMBOLS_FONT_FAMILY}"`,
    cursorBlink: true,
    scrollback: 5000,
    theme: { background: theme.background, foreground: theme.foreground, cursor: theme.cursor, selectionBackground: theme.selection, ...ansi() },
  };
  // JSON in a non-executed script tag; `<` escaped so nothing in it ends the tag.
  const json = JSON.stringify(options).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${TERMINAL_CSP}">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${XTERM_CSS}
@font-face{font-family:"${SYMBOLS_FONT_FAMILY}";src:url(data:font/ttf;base64,${SYMBOLS_FONT_BASE64}) format("truetype")}
html,body{margin:0;height:100%;background:${theme.background};overflow:hidden}
#t{position:absolute;top:4px;right:4px;bottom:4px;left:6px}
</style></head>
<body><div id="t"></div>
<script type="application/json" id="gn-options">${json}</script>
<script>${XTERM_JS}</script>
<script>${FIT_JS}</script>
<script>${BRIDGE}</script>
</body></html>`;
}

/** The JavaScript that hands the page one message. */
export function pageCall(json: string): string {
  return `window.__gn && window.__gn(${json});true;`;
}
