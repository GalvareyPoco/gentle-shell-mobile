import { LICENSE_TEXTS } from '../../screens/licenses.generated';
import { SCENE_NAMES, sceneSource } from '..';
import { SCENE_FONT_BOLD_WOFF2, SCENE_FONT_CODEPOINTS, SCENE_FONT_FAMILY, SCENE_FONT_REGULAR_WOFF2 } from '../font.generated';
import { SCENE_CELL_SCALES, SCENE_CSP, scenePage } from '../page';
import { FAKE_ASCENT, FAKE_DESCENT, kitApi, PAGE_DEFAULTS, runPage } from '../testing/sceneHarness';
import { flush } from '../../testing/relayHarness';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readFileSync } = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

// Every other frame draws one more rect: no frame follows the one before it, so each is painted as computed.
const DRAWS = "let k = 0; SCENES.x = { draw(g, t) { k++; g.rect(0, 0, 10, 10, '#ffffff'); if (k % 2) g.rect(0, 0, 1, 1, '#ffffff'); } };";
/** An ASCII scene: one glyph in every cell. */
const CELLS = "SCENES.x = { cell: () => ({ fg: '#ffffff', ch: '#', a: 1 }) };";

describe('frame cost (scene.rs run: the engine’s frame; the pace with the painting, which shares the page thread)', () => {
  it('reports the scene’s frame as the desktop times it, and paces by it plus the painting', () => {
    // Calm (12 a second, 4 %): 2 ms of scene work and 40 ms of painting take 42 ms of the page thread, so one frame every 1050 ms.
    const page = runPage(DRAWS, { motion: 'calm', cost: () => 2, paintCost: 40 });
    page.load();
    page.advance(10_000);
    const stats = page.posted.filter((m) => m.type === 'stats');
    // average and worst: the scene's frame as the desktop times it; the totals: with its painting.
    expect(stats[0]).toEqual({ type: 'stats', frames: 1, average: 2, worst: 2, totalAverage: 42, totalWorst: 42, interval: 1050 });
    const gaps = page.times.slice(3).map((t, i) => Math.round((t - page.times[i + 2]) * 1000));
    // Each frame starts 5 ms early (the slack) after the 1050 ms gap.
    expect(new Set(gaps)).toEqual(new Set([1045]));
  });

  it('paces a scene by its cost and painting: (cost + painting) ÷ share', () => {
    const page = runPage(DRAWS, { motion: 'calm', cost: () => 8, paintCost: 40 });
    page.load();
    page.advance(5000);
    expect(page.posted.filter((m) => m.type === 'stats')[0]).toMatchObject({ average: 8, interval: 1200 });
  });

  it('keeps the 500 ms budget on the scene’s frame, not on the painting', () => {
    const slowPaint = runPage(DRAWS, { cost: () => 1, paintCost: 600 });
    slowPaint.load();
    // 601 ms of page-thread work a frame: one frame in 4 s (the slowest pace).
    slowPaint.advance(30_000);
    expect(slowPaint.posted.filter((m) => m.type === 'error')).toEqual([]);
    expect(slowPaint.times.length).toBeGreaterThan(3);
    const slowScene = runPage(DRAWS, { cost: () => 600 });
    slowScene.load();
    slowScene.advance(60_000);
    expect(slowScene.times).toHaveLength(3);
    expect(slowScene.posted.filter((m) => m.type === 'error')).toEqual([{ type: 'error', message: 'Error: the frame took longer than 500 ms' }]);
  });
});

describe('the glyph font (ui.rs DEFAULT_MONO_CANDIDATES: DejaVu Sans Mono)', () => {
  const html = scenePage({ ...PAGE_DEFAULTS, code: DRAWS })!;

  it('lets the page load fonts from data: only; the rest of the policy is unchanged', () => {
    expect(SCENE_CSP).toBe(
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src data:; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'",
    );
    expect(SCENE_CSP).not.toMatch(/unsafe-eval|https?:|\*|blob:/);
  });

  it('embeds the regular and bold faces as data: fonts, and nothing else is fetched', () => {
    expect(SCENE_FONT_FAMILY).toBe('DejaVu Sans Mono');
    expect(html).toContain(`@font-face{font-family:"DejaVu Sans Mono";font-weight:400;src:url(data:font/woff2;base64,${SCENE_FONT_REGULAR_WOFF2}) format("woff2")}`);
    expect(html).toContain(`@font-face{font-family:"DejaVu Sans Mono";font-weight:700;src:url(data:font/woff2;base64,${SCENE_FONT_BOLD_WOFF2}) format("woff2")}`);
    const urls = [...html.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]);
    expect(urls).toHaveLength(2);
    for (const url of urls) expect(url).toMatch(/^data:font\/woff2;base64,[A-Za-z0-9+/]+=*$/);
  });

  it('is a WOFF2 subset, small enough to sit in every page', () => {
    for (const face of [SCENE_FONT_REGULAR_WOFF2, SCENE_FONT_BOLD_WOFF2]) {
      expect(atob(face).slice(0, 4)).toBe('wOF2');
      expect(face.length).toBeLessThan(40_000);
    }
  });

  it('has every glyph the kit and the twenty scenes draw', () => {
    const has = new Set(SCENE_FONT_CODEPOINTS);
    const drawn = new Set<number>();
    for (const name of SCENE_NAMES) {
      const api = kitApi(sceneSource(name)!);
      api.pick();
      api.setTheme({ bg: '#000000', text: '#ffffff', accent: '#f095c8', light: false });
      for (const [w, h] of [
        [412, 915],
        [1440, 900],
      ])
        for (const t of [0, 3, 11, 29, 61]) {
          const n = api.frame(w, h, t, 22, null);
          const out = api.out();
          for (let k = 0; k < n; k++) if (out[k * 10] === 3) drawn.add(Math.floor(out[k * 10 + 4]));
        }
    }
    expect(drawn.size).toBeGreaterThan(10);
    expect([...drawn].filter((c) => !has.has(c))).toEqual([]);
  });

  it('carries its license, verbatim, in assets/fonts and in About’s licenses', () => {
    const text = readFileSync(join(__dirname, '..', '..', '..', 'assets', 'fonts', 'LICENSE.dejavu'), 'utf8');
    expect(text).toMatch(/^Fonts are \(c\) Bitstream \(see below\)\. DejaVu changes are in public domain\./);
    expect(text).toContain('Bitstream Vera Fonts Copyright');
    expect(text).toContain('Arev Fonts Copyright');
    const entry = LICENSE_TEXTS.find((l) => l.text === text);
    expect(entry).toBeDefined();
    expect(entry!.name).toMatch(/DejaVu Sans Mono/);
    expect(entry!.license).toMatch(/Bitstream Vera/);
  });

  it('draws after the faces load, or after a second if they never say so', async () => {
    let done: () => void = () => undefined;
    const asked: string[] = [];
    const page = runPage(DRAWS, { fonts: { load: (font) => (asked.push(font), new Promise<void>((resolve) => (done = () => resolve()))) } });
    page.load();
    page.advance(500);
    expect(page.times).toEqual([]);
    expect(asked.sort()).toEqual(['13px "DejaVu Sans Mono"', 'bold 13px "DejaVu Sans Mono"']);
    done();
    await flush();
    page.advance(500);
    expect(page.times.length).toBeGreaterThan(0);

    const stuck = runPage(DRAWS, { fonts: { load: () => new Promise(() => undefined) } });
    stuck.load();
    stuck.advance(999);
    expect(stuck.times).toEqual([]);
    stuck.advance(100);
    expect(stuck.times.length).toBeGreaterThan(0);
  });
});

describe('the glyph baseline (mod.rs paint_run: y + (ascent − descent) / 2)', () => {
  it('draws on the alphabetic baseline, the font box centered on the cell', () => {
    const page = runPage(CELLS, { motion: 'still' });
    page.resize(44, 44);
    page.load();
    page.advance(100);
    const glyph = page.fake.drawn().find((c) => c.call === 'fillText')!;
    // kit.js `__put`: the glyph's middle at the cell's middle + 1, size 13 at a 22 px cell.
    expect(glyph.textBaseline).toBe('alphabetic');
    expect(glyph.args).toEqual(['#', 11, 12 + (13 * FAKE_ASCENT - 13 * FAKE_DESCENT) / 2]);
  });
});

describe('cell scale (the kit’s cell from the screen width)', () => {
  const { parts } = runPage(DRAWS);
  const widths = [360, 412, 600, 800, 1280];
  const at = (scale: string, cell = 22) => widths.map((w) => parts.cellFor(scale, w, cell));

  it('offers desktop, middle and fixed22', () => {
    expect(SCENE_CELL_SCALES).toEqual(['desktop', 'middle', 'fixed22']);
  });

  it('desktop: the desktop’s composition (1440 px at the theme’s cell, about 65 columns), never below 8 or above 22', () => {
    expect(at('desktop')).toEqual([8, 8, 9, 12, 20]);
    // About 65 columns once the cell is above the kit's minimum.
    expect(Math.round(1280 / parts.cellFor('desktop', 1280, 22))).toBe(64);
    expect(Math.round(800 / parts.cellFor('desktop', 800, 22))).toBe(67);
  });

  it('middle: 12–14 px and 30–35 columns on a 412 dp phone, growing with the width up to 22', () => {
    expect(at('middle')).toEqual([11, 13, 19, 22, 22]);
    const columns = 412 / parts.cellFor('middle', 412, 22);
    expect(columns).toBeGreaterThanOrEqual(30);
    expect(columns).toBeLessThanOrEqual(35);
    expect(Math.round(600 / parts.cellFor('middle', 600, 22))).toBe(32);
  });

  it('fixed22: the theme’s cell, as today, at any width', () => {
    expect(at('fixed22')).toEqual([22, 22, 22, 22, 22]);
    expect(at('fixed22', 30)).toEqual([30, 30, 30, 30, 30]);
  });

  it('follows the theme’s cell at desktop and middle, within 8–22', () => {
    expect(at('desktop', 30)).toEqual([8, 9, 13, 17, 22]);
    expect(at('middle', 10)).toEqual([8, 8, 9, 11, 18]);
  });

  it('reads anything else as fixed22', () => {
    for (const scale of ['', 'huge', '__proto__', 'constructor']) expect(parts.cellFor(scale, 412, 22)).toBe(22);
  });

  it('is handed to the page as a setting (fixed22 when missing) and the kit gets the cell for the window’s width', () => {
    const settings = (html: string) => JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(settings(scenePage({ ...PAGE_DEFAULTS, code: CELLS })!).cellScale).toBe('fixed22');
    const page = runPage(CELLS, { cellScale: 'middle' });
    expect(settings(page.html).cellScale).toBe('middle');
    page.resize(412, 915);
    page.load();
    page.advance(300);
    expect(page.cells[0]).toBe(13);
    // A foldable opening: the next frame gets the wider screen's cell.
    page.resize(600, 900);
    page.advance(300);
    expect(page.cells[page.cells.length - 1]).toBe(19);
    const fixed = runPage(CELLS);
    fixed.resize(412, 915);
    fixed.load();
    fixed.advance(300);
    expect(new Set(fixed.cells)).toEqual(new Set([22]));
  });
});
