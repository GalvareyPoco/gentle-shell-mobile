import { springCurve } from '../theme/motion';

export const DURATION = 6000;

export const DROP = ['...#...', '..###..', '.#####.', '.#o###.', '#o#####', '#o#####', '#######', '.#####.', '..###..'] as const;
export const DROPS = 28;
export const RAIN_FOR = 0.42;
export const FALL = 0.13;
export const FALL_SPREAD = 0.07;
export const SPLASH = 0.1;
export const RIPPLE_DOTS = 18;
export const SPRAY = 5;
export const CARD_IN: readonly [number, number] = [0.08, 0.2];
export const FADE: readonly [number, number] = [0.86, 0.98];
export const GLASS_COLS = 13;
export const GLASS_ROWS = 16;
export const GLASS_DOT = 4;
export const CARD_RISE = 14;

export function noise(i: number, salt: number): number {
  'worklet';
  let x = (Math.imul(i, 0x9e3779b9) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x2c1b3c6d) >>> 0;
  x = (x ^ (x >>> 12)) >>> 0;
  return (x & 0xffff) / 65535;
}

export function smoothstep(t: number): number {
  'worklet';
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

export function between(t: number, range: readonly [number, number]): number {
  'worklet';
  return smoothstep((t - range[0]) / (range[1] - range[0]));
}

export function timing(i: number): [number, number] {
  'worklet';
  return [0.02 + RAIN_FOR * noise(i, 2), FALL + FALL_SPREAD * noise(i, 3)];
}

export const LANDINGS: readonly number[] = Array.from({ length: DROPS }, (_, i) => {
  const [start, fall] = timing(i);
  return start + fall;
}).sort((a, b) => a - b);

export function level(t: number): number {
  'worklet';
  let landed = 0;
  for (let i = 0; i < DROPS; i++) {
    const [start, fall] = timing(i);
    if (t >= start + fall) landed++;
  }
  return landed / DROPS;
}

export function filledRows(level: number): number {
  'worklet';
  return Math.round(Math.min(1, Math.max(0, level)) * (GLASS_ROWS - 2));
}

export function filledAt(t: number, landings: readonly number[]): number {
  'worklet';
  let landed = 0;
  for (let i = 0; i < landings.length; i++) if (t >= landings[i]) landed++;
  return filledRows(landed / landings.length);
}

export function fadeAt(t: number): number {
  'worklet';
  return 1 - between(t, FADE);
}

export function cardShown(t: number): number {
  'worklet';
  return between(t, CARD_IN) * fadeAt(t);
}

export function cardRise(t: number): number {
  'worklet';
  return (1 - springCurve(Math.min(1, Math.max(0, (t - CARD_IN[0]) / (CARD_IN[1] - CARD_IN[0]))))) * CARD_RISE;
}

export function dropPlace(i: number, w: number, h: number): { x: number; floor: number; dot: number } {
  'worklet';
  return { x: w * (0.05 + 0.9 * noise(i, 1)), floor: h - 24 - 90 * noise(i, 4), dot: 3 + 2 * noise(i, 5) };
}

export function dropAt(i: number, t: number, w: number, h: number): { x: number; y: number; dot: number } | null {
  'worklet';
  const [start, fall] = timing(i);
  const age = (t - start) / fall;
  if (age < 0 || age >= 1) return null;
  const { x, floor, dot } = dropPlace(i, w, h);
  return { x, y: -30 + (floor + 30) * age * age, dot };
}

export function splashAt(i: number, t: number, w: number, h: number): { s: number; x: number; floor: number; dot: number } | null {
  'worklet';
  const [start, fall] = timing(i);
  if ((t - start) / fall < 1) return null;
  const s = (t - start - fall) / SPLASH;
  if (s >= 1) return null;
  return { s, ...dropPlace(i, w, h) };
}

function square(x: number, y: number, side: number): string {
  'worklet';
  return `M${x.toFixed(1)} ${y.toFixed(1)}h${side.toFixed(1)}v${side.toFixed(1)}h${(-side).toFixed(1)}Z`;
}

export function ripplePath(x: number, floor: number, s: number): string {
  'worklet';
  const radius = 6 + 34 * smoothstep(s);
  let d = '';
  for (let k = 0; k < RIPPLE_DOTS; k++) {
    const a = (k / RIPPLE_DOTS) * Math.PI * 2;
    d += square(x + radius * Math.cos(a) - 1.5, floor + radius * 0.28 * Math.sin(a) - 1.5, 3);
  }
  return d;
}

export function sprayPath(x: number, floor: number, s: number, dot: number): string {
  'worklet';
  let d = '';
  for (let k = 0; k < SPRAY; k++) {
    const side = k - (SPRAY - 1) / 2;
    d += square(x + side * 9 * s - dot / 2, floor - 26 * 4 * s * (1 - s) * (1 - 0.15 * Math.abs(side)) - dot / 2, dot * 0.9);
  }
  return d;
}

export function spritePath(sprite: readonly string[], mark: string, dot: number): string {
  let d = '';
  sprite.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === mark) d += square(x * dot, y * dot, dot * 0.9);
  });
  return d;
}

function hslOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hexOf(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export function waterColors(info: string): { body: string; glint: string } {
  const [h, s, l] = hslOf(info);
  return { body: info, glint: hexOf(h, s * 0.5, Math.min(l + 0.3, 0.95)) };
}
