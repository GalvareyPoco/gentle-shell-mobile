export const EQ_BARS = 34;
export const EQ_H = 40;

export const PAUSED_LEVEL = 0.08;

export const BUTTON_BARS: readonly number[] = [6, 11, 8];

export function barSeed(i: number, salt: number): number {
  'worklet';
  let x = (Math.imul(i, 0x9e3779b9) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x2c1b3c6d) >>> 0;
  x = (x ^ (x >>> 12)) >>> 0;
  return (x & 0xffff) / 65536;
}

export function barLevel(i: number, t: number, seed1: number = barSeed(i, 1), seed2: number = barSeed(i, 2)): number {
  'worklet';
  const x = i / EQ_BARS;
  const swell = 0.5 + 0.5 * Math.sin(t * 1.1 - x * 5.5);
  const roll = 0.5 + 0.5 * Math.sin(t * 0.6 + x * 9 + 1.3);
  const own = 0.5 + 0.5 * Math.sin(t * (2.2 + 2.6 * seed1) + 6.3 * seed2);
  const tilt = 0.75 + 0.25 * Math.sin(Math.PI * x);
  return Math.min(1, Math.max(0.06, (0.15 + 0.45 * swell * roll + 0.4 * own * swell) * tilt));
}

export function barHeight(level: number): number {
  'worklet';
  return 3 + level * (EQ_H - 3);
}

const BUTTON_RATES = [3.1, 2.3, 3.7];
const BUTTON_SWAY = 3;
const BUTTON_MAX = 12;

export function buttonBar(i: number, t: number): number {
  'worklet';
  const rest = BUTTON_BARS[i] ?? 8;
  return Math.min(BUTTON_MAX, Math.max(3, rest + BUTTON_SWAY * Math.sin(t * (BUTTON_RATES[i] ?? 3))));
}
