import { SYMBOLS_FONT_BASE64, SYMBOLS_FONT_VERSION } from '../../../assets/terminal/symbols.generated';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { fontChoices } from '../../theme/fonts';
import { terminalPage } from '../page';

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

/** The page's own bridge script (the last inline script). */
function bridgeScript(html: string): string {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  return scripts[scripts.length - 1];
}

/** Runs the bridge against a stand-in xterm and records what it posts and what Terminal got. */
function runBridge() {
  const posted: any[] = [];
  let options: any = null;
  class Terminal {
    rows = 24;
    cols = 80;
    modes = { applicationCursorKeysMode: false };
    constructor(o: any) {
      options = o;
    }
    loadAddon() {}
    open() {}
    onData() {}
    onResize() {}
    focus!: () => void;
    blur!: () => void;
  }
  const window: any = { ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) }, addEventListener() {}, open: () => ({}) };
  const document = { getElementById: () => ({ textContent: JSON.stringify({ fontSize: 13 }) }) };
  const calls: string[] = [];
  Terminal.prototype.focus = () => calls.push('focus');
  Terminal.prototype.blur = () => calls.push('blur');
  const FitAddon = { FitAddon: class { fit() {} } };
  new Function('window', 'document', 'Terminal', 'FitAddon', bridgeScript(terminalPage()))(window, document, Terminal, FitAddon);
  return { posted, options, window, calls };
}

describe('terminalPage', () => {
  it('declares the content security policy before any script', () => {
    const html = terminalPage();
    const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
    expect(html).toContain(meta);
    expect(html.indexOf(meta)).toBeLessThan(html.indexOf('<script'));
  });

  it('gives xterm a link handler that posts the link to the app instead of navigating', () => {
    expect(terminalPage()).toContain('linkHandler');
    const { posted, options, window } = runBridge();
    expect(options.linkHandler.allowNonHttpProtocols).toBe(true); // the app refuses, and shows, other schemes
    options.linkHandler.activate({}, 'intent://scan/#Intent;end', {});
    options.linkHandler.activate({}, 'https://example.com/a?b=c', {});
    expect(posted.filter((m) => m.type === 'link')).toEqual([
      { type: 'link', url: 'intent://scan/#Intent;end' },
      { type: 'link', url: 'https://example.com/a?b=c' },
    ]);
    expect(window.open('https://example.com/')).toBeNull(); // nothing in the page opens a window
  });

  it('focuses and blurs the terminal when the app asks', () => {
    const { window, calls } = runBridge();
    window.__gn({ type: 'blur' });
    window.__gn({ type: 'focus' });
    expect(calls).toEqual(['blur', 'focus']);
  });
});

describe('terminalPage symbols font', () => {
  const html = terminalPage();
  const options = JSON.parse(/<script type="application\/json" id="gn-options">([\s\S]*?)<\/script>/.exec(html)![1]);

  it('embeds the Nerd Fonts symbols as a data: font face, so Powerline and Nerd Font glyphs draw', () => {
    const face = /@font-face\{font-family:"Symbols Nerd Font Mono";src:url\(data:font\/ttf;base64,([A-Za-z0-9+/=]+)\) format\("truetype"\)\}/.exec(html);
    expect(face).not.toBeNull();
    // A TrueType file: version 1.0 (00 01 00 00), so base64 "AAEAAA".
    expect(face![1].startsWith('AAEAAA')).toBe(true);
    // Its size, noted: the font is most of the page.
    expect(face![1].length).toBe(SYMBOLS_FONT_BASE64.length);
    expect(SYMBOLS_FONT_VERSION).toBe('3.5.1');
  });

  it('keeps the system monospace font first and falls back to the symbols only for glyphs it lacks', () => {
    expect(options.fontFamily).toBe('monospace, "Symbols Nerd Font Mono"');
  });

  it('keeps the content security policy unchanged by the font', () => {
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
  });
});

describe('terminalPage with the chosen terminal font', () => {
  const optionsOf = (page: string) => JSON.parse(/<script type="application\/json" id="gn-options">([\s\S]*?)<\/script>/.exec(page)![1]);
  afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

  it('draws at the terminal font size (8–32 px, default 13) times the interface size, in the chosen family, the CSP unchanged', () => {
    expect(optionsOf(terminalPage()).fontSize).toBe(13);
    const family = fontChoices('terminal')[1];
    applyAppearance({ ...DEFAULT_APPEARANCE, terminalFontSize: 20, interfaceSize: 110, terminalFont: family });
    const page = terminalPage();
    const options = optionsOf(page);
    expect(options.fontSize).toBe(22);
    expect(options.fontFamily).toBe(`"${family}", monospace, "Symbols Nerd Font Mono"`);
    expect(page).toContain(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
  });

  it('follows the code font when the terminal font is left at its default (Same as code font)', () => {
    const family = fontChoices('code')[1];
    applyAppearance({ ...DEFAULT_APPEARANCE, codeFont: family });
    expect(optionsOf(terminalPage()).fontFamily).toBe(`"${family}", monospace, "Symbols Nerd Font Mono"`);
  });
});
