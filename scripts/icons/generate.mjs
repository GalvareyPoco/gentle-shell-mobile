// Writes the app icons: the pixel rose tinted per theme, plus an emblem per animated theme.

import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EMBLEMS, GRID, Grid } from './emblems.mjs';
import { BLACK, Canvas, WHITE, along, luminance, mix, rgb } from './raster.mjs';
import { ROSE, ROSE_SOURCE_COMMIT, desktopRose, roseDots } from './rose.mjs';

const require = createRequire(import.meta.url);
const { writePng } = require('./png.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..', '..');
const ASSETS = join(APP, 'assets');
const THEMES_DIR = join(APP, 'src', 'theme', 'themes');

const DEFAULT_THEME = 'Gentleman-Cute';

function listed(file, array) {
  const src = readFileSync(join(THEMES_DIR, file), 'utf8');
  const imports = Object.fromEntries([...src.matchAll(/^import (\w+) from '\.\/([\w./-]+\.json)';$/gm)].map((m) => [m[1], m[2]]));
  const body = new RegExp(`${array}: readonly PiTheme\\[\\] = \\[([^\\]]*)\\]`).exec(src);
  if (!body) throw new Error(`${array} not found in ${file}`);
  return body[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('...'))
    .map((id) => {
      if (!imports[id]) throw new Error(`${id} has no import in ${file}`);
      return JSON.parse(readFileSync(join(THEMES_DIR, imports[id]), 'utf8'));
    });
}

const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null);

function colorsOf(file) {
  const vars = file.vars ?? {};
  const resolve = (value, depth = 0) => {
    if (typeof value !== 'string') return null;
    if (value.startsWith('#')) return hex(value);
    return depth < 8 ? resolve(vars[value], depth + 1) : null;
  };
  const bg = resolve(file.export?.pageBg) ?? resolve(vars.bg) ?? resolve(file.bg);
  const accent = resolve(file.colors?.accent) ?? resolve(file.accent);
  const text = resolve(file.colors?.text) ?? resolve(file.text) ?? '#ffffff';
  if (!bg || !accent) throw new Error(`${file.name}: no background or accent`);
  const background = file.background && typeof file.background === 'object' ? file.background : {};
  const scene = typeof background.scene === 'string' ? background.scene.replace(/(\.js)+$/, '') : null;
  const sky = Array.isArray(background.sky) ? background.sky.map((c) => resolve(c)).filter(Boolean) : [];
  return { bg, accent, text, scene, sky };
}

/** A theme's name as an id an Android alias and an iOS icon name can carry. */
const idOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function variants() {
  const plain = listed('index.ts', 'GENTLE_THEMES').map((file) => ({ file, kind: 'rose' }));
  const animated = listed('examples.generated.ts', 'EXAMPLE_THEMES').map((file) => ({ file, kind: 'scene' }));
  return [...plain, ...animated].map(({ file, kind }) => {
    const c = colorsOf(file);
    const subject = kind === 'rose' ? 'rose' : c.scene;
    if (kind === 'scene' && !EMBLEMS[subject]) throw new Error(`no emblem for the scene ${subject} (${file.name})`);
    return { id: idOf(file.name), theme: file.name, kind, subject, bg: c.bg, accent: c.accent, text: c.text, sky: c.sky };
  });
}

/**
 * The icon's ground: for the rose, generate.py's plum gradient, bloom and sheen made from the
 * theme's background and accent; for a scene, its sky with the accent's bloom.
 */
function ground(canvas, v) {
  const bg = rgb(v.bg);
  const accent = rgb(v.accent);
  const light = luminance(bg) > 0.5;
  const stops =
    v.kind === 'scene' && v.sky.length
      ? v.sky.map((c, i) => [i / Math.max(1, v.sky.length - 1), rgb(c)])
      : [
          [0, mix(bg, accent, light ? 0.07 : 0.1)],
          [0.55, mix(bg, accent, light ? 0.02 : 0.03)],
          [1, bg],
        ];
  canvas.shade((_u, y) => [along(stops, y), 1]);
  const bloom = v.kind === 'scene' ? 0.2 : light ? 0.22 : 0.38;
  canvas.shade((u, y) => {
    const d = Math.hypot(u - 0.5, y - 0.36) / 0.37;
    const a = d >= 1 ? 0 : d <= 0.55 ? bloom - ((bloom - bloom * 0.21) * d) / 0.55 : bloom * 0.21 * (1 - (d - 0.55) / 0.45);
    return a > 0 ? [accent, a] : null;
  });
  canvas.shade((_u, y) => (y < 0.45 ? [WHITE, 0.1 * (1 - y / 0.45)] : null));
}

const DOTS = roseDots(ROSE);
const minX = Math.min(...DOTS.map(([x]) => x));
const maxX = Math.max(...DOTS.map(([x]) => x));
const minY = Math.min(...DOTS.map(([, y]) => y));
const maxY = Math.max(...DOTS.map(([, y]) => y));
const DOT_SHARE = 8.4 / 9.6;

function rose(canvas, cx, cy, width, v, solid = null) {
  const pitch = width / (maxX - minX + DOT_SHARE);
  const height = (maxY - minY + DOT_SHARE) * pitch;
  const ox = cx - width / 2 - minX * pitch;
  const oy = cy - height / 2 - minY * pitch;
  const accent = rgb(v.accent);
  const light = luminance(rgb(v.bg)) > 0.5;
  const stops = light
    ? [[0, mix(accent, WHITE, 0.25)], [0.35, accent], [1, mix(accent, BLACK, 0.3)]]
    : [[0, mix(accent, WHITE, 0.55)], [0.35, accent], [1, mix(accent, BLACK, 0.17)]];
  const dot = solid ? pitch : pitch * DOT_SHARE;
  for (const [x, y] of DOTS) {
    const px = ox + x * pitch;
    const py = oy + y * pitch;
    const color = solid ?? along(stops, (py - oy) / height);
    canvas.rect(px, py, px + dot, py + dot, color);
  }
}

function emblem(v) {
  const g = new Grid(GRID);
  const sky = v.sky.length ? v.sky.map(rgb) : [rgb(v.bg)];
  EMBLEMS[v.subject](g, { accent: rgb(v.accent), text: rgb(v.text), bg: rgb(v.bg), sky });
  const outline = mix(sky[Math.floor(sky.length / 2)], BLACK, 0.6);
  const solid = (x, y) => (g.get(x, y)?.a ?? 0) >= 0.6;
  const edge = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (!g.get(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push([x, y]);
  return { grid: g, edge, outline };
}

function drawEmblem(canvas, e, x0, y0, size, solid = null) {
  const cell = size / GRID;
  if (!solid) for (const [x, y] of e.edge) canvas.rect(x0 + x * cell, y0 + y * cell, x0 + (x + 1) * cell, y0 + (y + 1) * cell, e.outline, 0.7);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const c = e.grid.get(x, y);
      if (!c) continue;
      if (solid && c.a < 0.6) continue;
      const alpha = solid ? (luminance(c.c) < 0.03 ? 0.35 : 1) : c.a;
      canvas.rect(x0 + x * cell, y0 + y * cell, x0 + (x + 1) * cell, y0 + (y + 1) * cell, solid ?? c.c, alpha);
    }
  }
}

function subject(canvas, v, share, solid = null) {
  const s = canvas.width;
  if (v.kind === 'rose') rose(canvas, s / 2, s / 2 - s * 0.008, s * share, v, solid);
  else {
    const size = s * share;
    drawEmblem(canvas, emblem(v), (s - size) / 2, (s - size) / 2, size, solid);
  }
}

const SHARE = {
  // iOS masks the square itself: generate.py's rose (≈ 0.75 of the canvas) in the full square.
  ios: { rose: 0.72, scene: 0.78 },
  // Android's adaptive layer is 108 dp, of which a 66 dp circle is always shown: the rose within
  // it, an emblem's corners (stars, rain) may fall outside.
  adaptive: { rose: 0.54, scene: 0.56 },
  legacy: { rose: 0.68, scene: 0.74 },
};

const share = (layout, v) => SHARE[layout][v.kind];

function iosIcon(v, size) {
  const c = new Canvas(size);
  ground(c, v);
  subject(c, v, share('ios', v));
  return writePng(size, size, 3, c.bytes(3));
}

function adaptiveLayers(v) {
  const fg = new Canvas(432);
  subject(fg, v, share('adaptive', v));
  const bg = new Canvas(432);
  ground(bg, v);
  const mono = new Canvas(432);
  subject(mono, v, share('adaptive', v), WHITE);
  return { foreground: writePng(432, 432, 4, fg.bytes(4)), background: writePng(432, 432, 4, bg.bytes(4)), monochrome: writePng(432, 432, 4, mono.bytes(4)) };
}

function legacyIcon(v, size) {
  const c = new Canvas(size);
  ground(c, v);
  subject(c, v, share('legacy', v));
  c.roundMask(size * 0.04, size * 0.2);
  return writePng(size, size, 4, c.bytes(4));
}

/** The splash's rose: transparent, the rose half the width (Android draws it centered on the theme's background). */
function splashIcon(v) {
  const c = new Canvas(1024);
  rose(c, 512, 512, 512, v);
  return writePng(1024, 1024, 4, c.bytes(4));
}

/** Android's status bar icon: the rose's silhouette, white on transparent (the system tints it). */
function notificationIcon(v) {
  const c = new Canvas(96);
  rose(c, 48, 48, 88, v, WHITE);
  return writePng(96, 96, 4, c.bytes(4));
}

const written = [];
function out(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  written.push([relative(APP, path), bytes.length]);
}

function main() {
  const at = process.argv.indexOf('--desktop');
  if (at > 0) {
    const root = process.argv[at + 1];
    if (!root) throw new Error('usage: node scripts/icons/generate.mjs [--desktop <gentle-shell-gpui root>]');
    if (JSON.stringify(desktopRose(root)) !== JSON.stringify(ROSE)) throw new Error('rose.mjs differs from the desktop’s banner.rs ROSE: copy it again');
  }
  const all = variants();
  const fallback = all.find((v) => v.theme === DEFAULT_THEME);
  if (!fallback) throw new Error(`${DEFAULT_THEME} not found`);

  out(join(ASSETS, 'icon.png'), iosIcon(fallback, 1024));
  const layers = adaptiveLayers(fallback);
  out(join(ASSETS, 'android-icon-foreground.png'), layers.foreground);
  out(join(ASSETS, 'android-icon-background.png'), layers.background);
  out(join(ASSETS, 'android-icon-monochrome.png'), layers.monochrome);
  out(join(ASSETS, 'splash-icon.png'), splashIcon(fallback));
  out(join(ASSETS, 'favicon.png'), legacyIcon(fallback, 48));
  out(join(ASSETS, 'notification-icon.png'), notificationIcon(fallback));

  for (const v of all) {
    if (v === fallback) continue;
    out(join(ASSETS, 'icons', 'ios', `${v.id}@2x.png`), iosIcon(v, 120));
    out(join(ASSETS, 'icons', 'ios', `${v.id}@3x.png`), iosIcon(v, 180));
    out(join(ASSETS, 'icons', 'ios', `${v.id}@2x~ipad.png`), iosIcon(v, 167));
    const l = adaptiveLayers(v);
    for (const [name, bytes] of Object.entries(l)) out(join(ASSETS, 'icons', 'android', v.id, `${name}.png`), bytes);
    out(join(ASSETS, 'icons', 'android', v.id, 'legacy.png'), legacyIcon(v, 192));
  }

  const list = {
    generatedBy: 'node scripts/icons/generate.mjs; do not edit by hand',
    roseSource: `gentle-shell-gpui ${ROSE_SOURCE_COMMIT} crates/app/src/shared/banner.rs ROSE`,
    default: fallback.id,
    variants: all.map(({ id, theme, kind, subject: s, bg, accent }) => ({ id, theme, kind, subject: s, bg, accent })),
  };
  out(join(ASSETS, 'icons', 'variants.json'), Buffer.from(`${JSON.stringify(list, null, 2)}\n`));

  const bytes = written.reduce((sum, [, n]) => sum + n, 0);
  console.log(`wrote ${written.length} files, ${(bytes / 1024).toFixed(0)} KiB, ${all.length} variants (default ${fallback.id})`);
}

main();
