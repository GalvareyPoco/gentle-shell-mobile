import { sceneSource } from '../scenes';
import type { PiTheme } from './gentlemanCute';

export interface Backdrop {
  scene: string | null;
  sky: string[];
  speed: number;
  cell: number;
  veil: number;
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: Json, key: string): unknown => (Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);

function hex(text: string): string | null {
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(text)) return `#${[...text.slice(1)].map((c) => c + c).join('')}`.toLowerCase();
  return null;
}

function hexColors(text: string): string[] {
  return [...text.matchAll(/#([0-9a-fA-F]{6})(?![0-9a-fA-F])/g)].map((m) => `#${m[1].toLowerCase()}`);
}

export function parseBackdrop(file: PiTheme): Backdrop | null {
  const theme = file as unknown as Json;
  const background = isObject(own(theme, 'background')) ? (own(theme, 'background') as Json) : {};
  const vars = isObject(own(theme, 'vars')) ? (own(theme, 'vars') as Json) : {};
  const resolve = (value: unknown, depth = 0): string | null => {
    if (typeof value !== 'string' || !value) return null;
    if (value.startsWith('#')) return hex(value);
    return depth < 8 ? resolve(own(vars, value), depth + 1) : null;
  };
  const named = own(background, 'scene') ?? own(theme, 'wallpaper');
  const name = typeof named === 'string' ? named.replace(/(\.js)+$/, '') : '';
  const scene = name && sceneSource(name) !== null ? name : null;
  const skyValue = own(background, 'sky');
  const wallSky = own(vars, 'wall-sky');
  const sky = Array.isArray(skyValue)
    ? skyValue.map((c) => resolve(c)).filter((c): c is string => c !== null)
    : typeof skyValue === 'string'
      ? hexColors(skyValue)
      : typeof wallSky === 'string'
        ? hexColors(wallSky)
        : [];
  if (scene === null && sky.length === 0) return null;
  const number = (key: string): number | null => {
    const value = own(background, key) ?? own(theme, key);
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    scene,
    sky,
    speed: clamp(number('speed') ?? 1, 0, 16),
    cell: clamp(number('cell') ?? 22, 10, 40),
    veil: clamp(number('veil') ?? 0.5, 0, 1),
  };
}
