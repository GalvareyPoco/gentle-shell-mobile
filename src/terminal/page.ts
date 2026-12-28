import { SYMBOLS_FONT_BASE64, SYMBOLS_FONT_FAMILY } from '../../assets/terminal/symbols.generated';
import { FIT_JS, XTERM_CSS, XTERM_JS } from '../../assets/terminal/xterm.generated';
import { colors, type } from '../theme';
import { current } from '../theme/appearance';
import { cssFamily } from '../theme/fonts';
import { themed } from '../theme/store';
import { THEMES, themeNamed } from '../theme/themes';
import { ansiTable, xtermAnsi } from '../ui/ansi';
import { TERMINAL_LINKS } from './links';
import { TERMINAL_TOUCH } from './touchScroll';
import { TERMINAL_SELECT } from './touchSelect';

export interface PageTheme {
  background: string;
  foreground: string;
  cursor: string;
  selection: string;
  fontSize: number;
  fontFamily: string;
}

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

export const TERMINAL_THEME: PageTheme = themed(terminalTheme);

const ansi = () => xtermAnsi(ansiTable(themeNamed(current.theme) ?? THEMES[0]));

export const TERMINAL_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

const BRIDGE = `
(function () {
  ${TERMINAL_LINKS}
  ${TERMINAL_TOUCH}
  ${TERMINAL_SELECT}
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
  var holder = document.getElementById('t');
  term.open(holder);
  fit.fit();
  term.registerLinkProvider({
    provideLinks: function (y, callback) {
      var links = terminalLinks.onRow(term, y - 1).map(function (found) {
        var link = found.link;
        return {
          range: found.range,
          text: found.text,
          activate: function () {
            if (term.hasSelection()) return;
            post(link.url ? { type: 'link', url: link.url } : { type: 'path', path: link.path, line: link.line, column: link.column });
          }
        };
      });
      callback(links.length ? links : undefined);
    }
  });
  // xterm keeps the links of the last row pointed at, even after the row changes: pointing at
  // another row and back makes it read again what is under the finger. Unseen by the shell's
  // mouse reports, which listen above this element.
  term.element.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'touch' && event.target.closest('.scrollbar')) event.stopPropagation();
    var screen = term.element.querySelector('.xterm-screen');
    var box = screen.getBoundingClientRect();
    var row = box.height / term.rows;
    var point = function (y) { screen.dispatchEvent(new MouseEvent('mousemove', { clientX: event.clientX, clientY: y, bubbles: false })); };
    point(event.clientY - box.top < row * 1.5 ? box.bottom - row / 2 : box.top + row / 2);
    point(event.clientY);
  }, true);
  var appCursor = false;
  var modes = function () {
    var on = !!term.modes.applicationCursorKeysMode;
    if (on !== appCursor) { appCursor = on; post({ type: 'modes', applicationCursor: on }); }
  };
  var selection = touchSelect(term, holder, post);
  var written = function () {
    modes();
    selection.settle();
  };
  window.__gn = function (m) {
    if (m.type === 'write') term.write(m.data, written);
    else if (m.type === 'reset') term.reset();
    else if (m.type === 'focus') term.focus();
    else if (m.type === 'blur') term.blur();
    else if (m.type === 'selectAll') selection.all();
    else if (m.type === 'unselect') selection.clear();
    else if (m.type === 'copy') selection.copy(m.id);
    else if (m.type === 'keyboard') selection.keyboard(m.up);
  };
  var typed = null;
  term.onData(function (data) {
    if (typed === null) post({ type: 'input', data: data });
    else typed += data;
  });
  touchScroll(term, function (work) {
    typed = '';
    work();
    var data = typed;
    typed = null;
    if (data) post({ type: 'input', data: data });
  });
  term.onResize(function (s) {
    if (term.hasSelection()) selection.clear();
    post({ type: 'size', rows: s.rows, cols: s.cols });
  });
  window.addEventListener('resize', function () { fit.fit(); });
  post({ type: 'ready', rows: term.rows, cols: term.cols });
})();
`;

export function terminalPage(theme: PageTheme = terminalTheme()): string {
  const options = {
    fontSize: theme.fontSize,
    fontFamily: `${theme.fontFamily}, "${SYMBOLS_FONT_FAMILY}"`,
    cursorBlink: true,
    scrollback: 5000,
    theme: { background: theme.background, foreground: theme.foreground, cursor: theme.cursor, selectionBackground: theme.selection, ...ansi() },
  };
  const json = JSON.stringify(options).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${TERMINAL_CSP}">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${XTERM_CSS}
@font-face{font-family:"${SYMBOLS_FONT_FAMILY}";src:url(data:font/ttf;base64,${SYMBOLS_FONT_BASE64}) format("truetype")}
html,body{margin:0;height:100%;background:${theme.background};overflow:hidden;touch-action:none}
#t{position:absolute;top:4px;right:4px;bottom:4px;left:6px;-webkit-touch-callout:none}
.gn-grip{position:fixed;z-index:20;width:18px;height:18px;pointer-events:none;background:${theme.cursor}}
</style></head>
<body><div id="t"></div>
<script type="application/json" id="gn-options">${json}</script>
<script>${XTERM_JS}</script>
<script>${FIT_JS}</script>
<script>${BRIDGE}</script>
</body></html>`;
}

export function pageCall(json: string): string {
  return `window.__gn && window.__gn(${json});true;`;
}
