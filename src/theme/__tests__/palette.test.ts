import { colors } from '../colors';
import { gentlemanCute } from '../gentlemanCute';
import { blend, contrast, derivePalette, palette, parseTheme, withHue } from '../palette';
import { card, field, island } from '../surfaces';

describe('the palette, derived as the desktop derives it (ui.rs Palette::new)', () => {
  it('reads the theme file as themes.rs parse_pi_theme does', () => {
    const t = parseTheme(gentlemanCute);
    expect(t).toMatchObject({
      light: false,
      bg: '#060407',
      fg: '#F6EFF3',
      muted: '#A78E9B',
      faint: '#76616B',
      accent: '#F095C8',
      accentActive: '#FFB1DD', // borderAccent → activePink
      raised: '#2A1523', // userMessageBg
      border: '#563040',
      heading: '#E0C27A', // toolTitle → champagne
      info: '#A9C7EE', // no `blue` var: syntaxFunction → powderBlue
      success: '#B4E7C7',
      danger: '#FF718F',
      warning: '#F2B86D',
      selection: '#28121E',
    });
  });

  it('gives Gentleman-Cute the JSON colors for the roles it names and the derived glass roles opaque', () => {
    const tint = blend('#F6EFF3', '#F095C8', 0.6);
    const tinted = (x: number) => blend('#060407', tint, x);
    expect(palette).toMatchObject({
      raised: '#2A1523',
      borderStrong: '#563040',
      fg: '#F6EFF3',
      muted: '#A78E9B',
      accent: '#F095C8',
      champagne: '#E0C27A',
      info: '#A9C7EE',
      success: '#B4E7C7',
      danger: '#FF718F',
      warning: '#F2B86D',
      window: blend('#060407', '#F6EFF3', 0.03),
      panel: tinted(0.045),
      surface: tinted(0.09),
      surfaceHover: tinted(0.15),
      well: tinted(0.02),
      popover: tinted(0.065),
      screen: tinted(0.055),
      backdrop: 'rgba(0,0,0,0.44)',
    });
    expect(palette.panel).toBe('#110C10');
    expect(palette.surface).toBe('#1B141A');
    expect(palette.border).toBe('rgba(53,40,49,0.69)');
    // Teal and purple: info turned to 172° and 275°, its saturation and lightness kept.
    expect(palette.teal).toBe(withHue('#A9C7EE', 172));
    expect(palette.purple).toBe(withHue('#A9C7EE', 275));
    // Inline code: the teal on the popover color mixed 14 % toward it.
    expect(palette.codeBacking).toBe(blend(palette.popover, palette.teal, 0.14));
    // The syntax colors the theme names.
    expect(palette.syntax).toEqual({
      comment: '#A78E9B',
      keyword: '#F095C8',
      function: '#A9C7EE',
      variable: '#F6EFF3',
      string: '#B4E7C7',
      number: '#F2B86D',
      type: '#E0C27A',
      operator: '#C4DAF6',
      punctuation: '#A78E9B',
    });
  });

  it('nudges a role that would not read on its backings, as contrast.rs readable does', () => {
    // dim (#76616B) is under 3:1 on the pressed surface (#291F27): faint moves just far enough.
    const backings = [palette.popover, palette.screen, palette.panel, palette.surface, palette.surfaceHover, palette.raised, palette.well];
    const worst = (c: string) => Math.min(...backings.map((b) => contrast(c, b)));
    expect(worst('#76616B')).toBeLessThan(3);
    expect(palette.faint).not.toBe('#76616B');
    expect(worst(palette.faint)).toBeGreaterThanOrEqual(3);
    expect(worst(palette.faint)).toBeLessThan(3.2);
  });

  it('a light theme gets a light window and a lighter backdrop', () => {
    const light = derivePalette(parseTheme({ name: 'Paper', vars: { bg: '#FFFFFF' }, colors: { text: '#1F2328' } }));
    expect(light.backdrop).toBe('rgba(0,0,0,0.25)');
    expect(light.raised).toBe(blend('#FFFFFF', '#1F2328', 0.14));
  });

  it('keeps the old token names and adds the desktop roles', () => {
    for (const name of ['bg', 'fg', 'muted', 'dim', 'accent', 'border', 'borderSubtle', 'raised', 'selection', 'edge', 'tint', 'window', 'panel', 'surface', 'hover', 'line', 'well'] as const) {
      expect(typeof colors[name]).toBe('string');
    }
    expect(colors.surfaceHover).toBe(palette.surfaceHover);
    expect(colors.borderStrong).toBe('#563040');
    expect(colors.popover).toBe(palette.popover);
    expect(colors.teal).toBe(palette.teal);
    expect(colors.purple).toBe(palette.purple);
    expect(colors.faint).toBe(palette.faint);
    expect(colors.petal).toBe('#F095C8');
  });
});

describe('surfaces (ui.rs island, card, field)', () => {
  it('island: popover fill, radius 18, border-strong at 0.8, the backdrop shadow', () => {
    expect(island()).toMatchObject({ backgroundColor: palette.popover, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(86,48,64,0.8)', shadowOffset: { width: 0, height: 10 }, shadowRadius: 15 });
  });

  it('card: surface, radius 12, border; field: well, height 34, radius 8, px 12, input border', () => {
    expect(card()).toMatchObject({ backgroundColor: palette.surface, borderRadius: 12, borderWidth: 1, borderColor: palette.border });
    expect(field()).toMatchObject({ backgroundColor: palette.well, minHeight: 34, borderRadius: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: palette.input });
  });
});
