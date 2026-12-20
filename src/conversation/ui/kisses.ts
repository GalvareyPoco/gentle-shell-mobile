import type { TypingKisses } from '../../theme/appearance';
import { springCurve } from '../../theme/motion';

export const KISS = { life: 900, gap: 90, max: 10 } as const;

export const LIPS = ['..###.###..', '.#########.', '###########', '#ooooooooo#', '.#########.', '..#######..'] as const;
export const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'] as const;

export interface Kiss {
  id: number;
  born: number;
  x: number;
  y: number;
}

export function kissPlays(choice: TypingKisses, reducedMotion: boolean): boolean {
  return choice === 'auto' && !reducedMotion;
}

export function blowKiss(kisses: readonly Kiss[], before: number, length: number, now: number, at: { x: number; y: number }, id: number): readonly Kiss[] {
  if (length <= before) return kisses;
  const alive = kisses.filter((k) => now - k.born < KISS.life);
  const last = alive[alive.length - 1];
  if ((last && now - last.born < KISS.gap) || alive.length >= KISS.max) return alive.length === kisses.length ? kisses : alive;
  return [...alive, { id, born: now, x: at.x, y: at.y }];
}

export function noise(i: number, salt: number): number {
  'worklet';
  let x = (Math.imul(i, 0x9e3779b9) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x2c1b3c6d) >>> 0;
  x = (x ^ (x >>> 12)) >>> 0;
  return (x & 0xffff) / 65535;
}

export function kissFrame(i: number, age: number): { dx: number; dy: number; dot: number; alpha: number } {
  'worklet';
  const travel = 1 - (1 - age) ** 3;
  const rise = 26 + 18 * noise(i, 2);
  const drift = (noise(i, 1) * 2 - 1) * 12;
  const sway = Math.sin(age * 9 + i) * 4;
  const grow = springCurve(Math.min(age * 3, 1));
  return {
    dx: drift * travel + sway,
    dy: -rise * travel,
    dot: (1.1 + 0.4 * noise(i, 3)) * (0.5 + 0.5 * grow),
    alpha: age > 0.55 ? (1 - age) / 0.45 : 1,
  };
}

export const isHeart = (i: number) => i % 4 === 3;
