import { SYMBOLS_FONT_BASE64, SYMBOLS_FONT_VERSION } from '../../../assets/terminal/symbols.generated';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { fontChoices } from '../../theme/fonts';
import { terminalPage } from '../page';
import { bridgeScript, runPage } from '../../testing/terminal/testPage';

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

describe('terminalPage', () => {
  it('declares the content security policy before any script', () => {
    const html = terminalPage();
    const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
    expect(html).toContain(meta);
    expect(html.indexOf(meta)).toBeLessThan(html.indexOf('<script'));
  });

  it('gives xterm a link handler that posts the link to the app instead of navigating', () => {
    expect(terminalPage()).toContain('linkHandler');
    const { posted, state: { options }, window } = runPage();
    expect(options.linkHandler.allowNonHttpProtocols).toBe(true);
    options.linkHandler.activate({}, 'intent://scan/#Intent;end', {});
    options.linkHandler.activate({}, 'https://example.com/a?b=c', {});
    expect(posted.filter((m) => m.type === 'link')).toEqual([
      { type: 'link', url: 'intent://scan/#Intent;end' },
      { type: 'link', url: 'https://example.com/a?b=c' },
    ]);
    expect(window.open('https://example.com/')).toBeNull();
  });

  it('focuses and blurs the terminal when the app asks', () => {
    const { window, calls } = runPage();
    window.__gn({ type: 'blur' });
    window.__gn({ type: 'focus' });
    expect(calls).toEqual(['blur', 'focus']);
  });
});

describe('terminalPage links', () => {
  it('carries the link finder as inert text of its own script, with nothing that could end it', () => {
    const script = bridgeScript(terminalPage());
    expect(script).toContain('var terminalLinks =');
    expect(script).not.toMatch(/<\/?script|<!--/i);
    expect(script).toMatch(/^[\x00-\x7f]*$/);
  });

  it('posts what was tapped as data, and nothing before a tap', () => {
    const page = runPage({ rows: [{ text: 'src/app.ts:42:7 https://x.dev/a' }] });
    page.linksAt(0);
    expect(page.posted.map((m) => m.type)).toEqual(['ready']);
    expect(page.tapped(0)).toEqual([
      { type: 'path', path: 'src/app.ts', line: 42, column: 7 },
      { type: 'link', url: 'https://x.dev/a' },
    ]);
  });
});

describe('terminalPage symbols font', () => {
  const html = terminalPage();
  const options = JSON.parse(/<script type="application\/json" id="gn-options">([\s\S]*?)<\/script>/.exec(html)![1]);

  it('embeds the Nerd Fonts symbols as a data: font face, so Powerline and Nerd Font glyphs draw', () => {
    const face = /@font-face\{font-family:"Symbols Nerd Font Mono";src:url\(data:font\/ttf;base64,([A-Za-z0-9+/=]+)\) format\("truetype"\)\}/.exec(html);
    expect(face).not.toBeNull();
    expect(face![1].startsWith('AAEAAA')).toBe(true);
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
