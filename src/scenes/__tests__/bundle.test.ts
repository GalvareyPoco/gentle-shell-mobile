import { LICENSE_TEXTS } from '../../screens/licenses.generated';
import { SCENE_NAMES, SCENES_LICENSE, sceneSource } from '..';
import { KIT_JS, KIT_SOURCE_COMMIT } from '../kit.generated';
import { embeddable } from '../page';
import { kitApi } from '../../testing/scenes/sceneHarness';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readFileSync, readdirSync } = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string; readdirSync(path: string): string[] };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

describe('bundled scenes', () => {
  it('are the desktop’s twenty built-in scenes, in its order, from the commit the app follows', () => {
    expect(SCENE_NAMES).toEqual([
      'aurora',
      'petals',
      'rosefall',
      'heavy-rain-forest',
      'tube-amp',
      'context-rain',
      'egdev-pulso',
      'panda',
      'gentle-panda',
      'cloud-drift',
      'fireflies',
      'honu-lagoon',
      'jellyfish',
      'koi-pond',
      'lantern-night',
      'moonlit',
      'neon-rain',
      'sakura-dusk',
      'snow-cabin',
      'star-voyage',
    ]);
    expect(KIT_SOURCE_COMMIT).toBe('d67fc27307dcfb12e8bea329f18838e029b8e557');
    expect(KIT_JS).toContain('globalThis.__api = {');
  });

  it('each load in the kit, add one scene and can be embedded as they are', () => {
    for (const name of SCENE_NAMES) {
      const code = sceneSource(name)!;
      expect(embeddable(code)).toBe(true);
      const into: Record<string, unknown> = {};
      const api = kitApi(code, into);
      expect(api.pick()).toBe(true);
    }
    expect(embeddable(KIT_JS)).toBe(true);
  });

  it('runs only bundled scenes by name', () => {
    for (const name of ['', 'constructor', '__proto__', 'toString', 'aurora.js', '../aurora']) expect(sceneSource(name)).toBeNull();
    expect(sceneSource('aurora')).toContain('SCENES');
  });

  it('keeps the MIT notice in the bundle, in src/scenes/LICENSE and in About’s licenses', () => {
    expect(SCENES_LICENSE).toMatch(/^MIT License\n\nCopyright \(c\) 2026 0toshigami\n/);
    expect(readFileSync(join(__dirname, '..', 'LICENSE'), 'utf8')).toBe(SCENES_LICENSE);
    const entry = LICENSE_TEXTS.find((l) => l.text === SCENES_LICENSE);
    expect(entry).toMatchObject({ license: 'MIT' });
    expect(entry!.name).toMatch(/0toshigami/);
  });

  it('bundles no picture (the example picture is CC BY-SA, left out)', () => {
    expect(readdirSync(join(__dirname, '..')).filter((f) => /\.(jpe?g|png|gif|webp)$/i.test(f))).toEqual([]);
    for (const name of SCENE_NAMES) expect(sceneSource(name)).not.toMatch(/yozakura/);
  });
});
