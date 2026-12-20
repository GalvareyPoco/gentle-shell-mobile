/**
 * @jest-environment node
 */

import { DEFAULT_ICON, ICON_VARIANTS, iconVariantFor, iconVariantForTheme } from '../appIcon';
import { parseBackdrop } from '../backdrop';
import { parseTheme } from '../palette';
import { GENTLE_THEMES, THEMES } from '../themes';
import { EXAMPLE_THEMES } from '../themes/examples.generated';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins and the generator's PNG reader, loaded only by this test */
const fs = require('fs') as { existsSync(p: string): boolean; readFileSync(p: string): Uint8Array & { readUInt32BE(at: number): number } };
const path = require('path') as { resolve(...parts: string[]): string };
const { readPng } = require('../../../scripts/icons/png') as { readPng(bytes: Uint8Array): { width: number; height: number; channels: number; pixels: Uint8Array } };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const ASSETS = path.resolve(__dirname, '../../../assets');
type Png = ReturnType<typeof readPng>;
const decoded = new Map<string, Png>();
/** The PNG at `file` under assets/, decoded once per run (several tests look at the same layers). */
const png = (file: string): Png => {
  let p = decoded.get(file);
  if (!p) decoded.set(file, (p = readPng(fs.readFileSync(path.resolve(ASSETS, file)))));
  return p;
};
/** A PNG's size and channels, from its header alone (8-bit RGB is 3 channels, RGBA 4): what the size checks need, without decoding every pixel. */
const header = (file: string) => {
  const bytes = fs.readFileSync(path.resolve(ASSETS, file));
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[bytes[25]] ?? 0;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), channels };
};
const lower = (hex: string) => hex.toLowerCase();

describe('the icon variants', () => {
  it('are one per bundled theme, in the themes’ order, with ids a launcher alias and an iOS icon name can carry', () => {
    expect(ICON_VARIANTS.map((v) => v.theme)).toEqual(THEMES.map((t) => t.name));
    const ids = ICON_VARIANTS.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(iconVariantFor('Koi Pond').id).toBe('koi_pond');
    expect(iconVariantFor('Clay Light').id).toBe('clay_light');
  });

  it('default to Gentleman-Cute’s rose', () => {
    expect(DEFAULT_ICON).toBe('gentleman_cute');
    expect(iconVariantFor('Gentleman-Cute')).toMatchObject({ id: 'gentleman_cute', kind: 'rose', subject: 'rose', bg: '#060407', accent: '#f095c8' });
  });

  it.each(GENTLE_THEMES.map((t) => [t.name, t] as const))('%s: the rose, on the theme’s background in its accent', (name, file) => {
    const roles = parseTheme(file);
    expect(iconVariantFor(name)).toMatchObject({ theme: name, kind: 'rose', subject: 'rose', bg: lower(roles.bg), accent: lower(roles.accent) });
  });

  it.each(EXAMPLE_THEMES.map((t) => [t.name, t] as const))('%s: its scene’s subject, in the theme’s colors', (name, file) => {
    const roles = parseTheme(file);
    expect(iconVariantFor(name)).toMatchObject({ theme: name, kind: 'scene', subject: parseBackdrop(file)!.scene, bg: lower(roles.bg), accent: lower(roles.accent) });
  });

  it('names the subjects the user asked for: koi, panda, jellyfish, lanterns', () => {
    expect(iconVariantFor('Koi Pond').subject).toBe('koi-pond');
    expect(iconVariantFor('Panda').subject).toBe('panda');
    expect(iconVariantFor('Gentle Panda').subject).toBe('gentle-panda');
    expect(iconVariantFor('Jellyfish').subject).toBe('jellyfish');
    expect(iconVariantFor('Lantern Night').subject).toBe('lantern-night');
    // Rosefall Pink draws the Rosefall scene: the same subject, its own colors.
    expect(iconVariantFor('Rosefall Pink')).toMatchObject({ subject: 'rosefall', accent: '#f4a1b5' });
  });

  it('give a theme without a variant the rose of the nearest built-in, by its colors', () => {
    expect(iconVariantForTheme({ name: 'Night Blue', bg: '#05070e', text: '#eeeeee', accent: '#80b0c8' }).id).toBe('gentle');
    expect(iconVariantForTheme({ name: 'Paper', bg: '#f8f7f4', text: '#222222', accent: '#4a70a0' }).id).toBe('studio_light');
    expect(iconVariantForTheme({ name: 'Hot Pink', bg: '#050305', text: '#ffffff', accent: '#f53a8a' }).id).toBe('gentleman_sexy');
    // A bundled theme keeps its own.
    expect(iconVariantForTheme(THEMES.find((t) => t.name === 'Panda')!).id).toBe('panda');
  });

  it('give an unknown name the default', () => {
    expect(iconVariantFor('No Such Theme').id).toBe(DEFAULT_ICON);
    expect(iconVariantFor('').id).toBe(DEFAULT_ICON);
  });
});

describe('the generated icons (scripts/icons/generate.mjs)', () => {
  const others = ICON_VARIANTS.filter((v) => v.id !== DEFAULT_ICON);

  it('default: an opaque 1024 px app icon, Android’s adaptive layers at 432 px, the splash rose and the favicon', () => {
    const icon = header('icon.png');
    expect([icon.width, icon.height, icon.channels]).toEqual([1024, 1024, 3]);
    for (const layer of ['android-icon-foreground.png', 'android-icon-background.png', 'android-icon-monochrome.png']) expect([header(layer).width, header(layer).height]).toEqual([432, 432]);
    expect([header('splash-icon.png').width, header('splash-icon.png').channels]).toEqual([1024, 4]);
    expect(header('favicon.png').width).toBe(48);
  });

  it.each(others.map((v) => [v.id] as const))('%s: iOS 120, 180 and 167 px (opaque), Android 432 px layers and a 192 px legacy icon', (id) => {
    for (const [file, size] of [[`icons/ios/${id}@2x.png`, 120], [`icons/ios/${id}@3x.png`, 180], [`icons/ios/${id}@2x~ipad.png`, 167]] as const) {
      const p = header(file);
      expect([p.width, p.height, p.channels]).toEqual([size, size, 3]);
    }
    for (const layer of ['foreground', 'background', 'monochrome']) {
      const p = header(`icons/android/${id}/${layer}.png`);
      expect([p.width, p.height]).toEqual([432, 432]);
    }
    expect(header(`icons/android/${id}/legacy.png`).width).toBe(192);
  });

  it('the default variant has no alternate files: it is the app’s own icon', () => {
    expect(fs.existsSync(path.resolve(ASSETS, `icons/ios/${DEFAULT_ICON}@2x.png`))).toBe(false);
    expect(fs.existsSync(path.resolve(ASSETS, `icons/android/${DEFAULT_ICON}`))).toBe(false);
  });

  it('draws each Android monochrome layer as one color with alpha (the launcher tints it)', () => {
    for (const v of ICON_VARIANTS) {
      const p = png(v.id === DEFAULT_ICON ? 'android-icon-monochrome.png' : `icons/android/${v.id}/monochrome.png`);
      expect(p.channels).toBe(4);
      let shown = 0;
      const tinted: string[] = [];
      for (let i = 0; i < p.pixels.length; i += 4) {
        if (p.pixels[i + 3] === 0) continue;
        shown++;
        if (p.pixels[i] !== 255 || p.pixels[i + 1] !== 255 || p.pixels[i + 2] !== 255) tinted.push(`${v.id} pixel ${i / 4}: ${p.pixels[i]},${p.pixels[i + 1]},${p.pixels[i + 2]}`);
      }
      // One expect per layer, not per pixel: the first few off-white pixels name the fault.
      expect(tinted.slice(0, 5)).toEqual([]);
      expect(shown).toBeGreaterThan(432 * 432 * 0.03);
    }
  });

  it('keeps each icon recognisable at 48 px: its subject covers a fair share of the layer, apart from the background', () => {
    // The rose's dots leave gaps (the desktop's pixel texture): its silhouette is what covers.
    for (const v of others) {
      const fg = png(`icons/android/${v.id}/${v.kind === 'rose' ? 'monochrome' : 'foreground'}.png`);
      let covered = 0;
      for (let i = 3; i < fg.pixels.length; i += 4) if (fg.pixels[i] > 128) covered++;
      const share = covered / (fg.width * fg.height);
      expect(share).toBeGreaterThan(0.08);
      expect(share).toBeLessThan(0.45);
    }
  });
});
