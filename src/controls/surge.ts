export const SURGE_DURATION = 4400;

// The timeline, as fractions of `SURGE_DURATION`.
export const SURGE_LAP_END = 0.42;
export const SURGE_SHAKE_START = 0.46;
export const SURGE_BLOOM = 0.64;
export const SURGE_JOLT = 0.08;
export const SURGE_SHAKE = 7;
export const SURGE_JOLT_GAIN = 1.6;
export const SURGE_COMET_FADE = 0.12;
export const SURGE_FLARE_ALONE = 0.24;
export const SURGE_CORE_FADE = 0.1;
export const SURGE_INSET = 6;
export const SURGE_RADIUS = 11;

export interface SurgeLevel {
  lap: number;
  flare: boolean;
  tremble: number;
  hatch: boolean;
  rose: boolean;
}

export const SURGE_MAX: SurgeLevel = { lap: 1, flare: true, tremble: 1, hatch: true, rose: true };

export function surgeLevel(name: string): SurgeLevel | null {
  const quiet: SurgeLevel = { lap: 1, flare: false, tremble: 0, hatch: false, rose: false };
  switch (name) {
    case 'minimal':
      return { ...quiet, lap: 0.25 };
    case 'low':
      return { ...quiet, lap: 0.5 };
    case 'medium':
      return { ...quiet, flare: true };
    case 'high':
      return { ...quiet, flare: true, tremble: 0.45 };
    case 'xhigh':
      return { ...quiet, flare: true, tremble: 0.75, hatch: true };
    case 'max':
      return { ...SURGE_MAX };
    default:
      return null;
  }
}

export function surgeLapEnd(level: SurgeLevel): number {
  'worklet';
  return SURGE_LAP_END * (0.45 + 0.55 * level.lap);
}

export function surgeEnd(level: SurgeLevel): number {
  'worklet';
  if (level.hatch) return 1;
  if (level.tremble > 0) return SURGE_BLOOM + SURGE_CORE_FADE;
  if (level.flare) return SURGE_LAP_END + 0.04 + SURGE_FLARE_ALONE;
  return surgeLapEnd(level) + SURGE_COMET_FADE;
}

export function surgeDuration(level: SurgeLevel): number {
  const end = surgeEnd(level);
  return end === 1 ? SURGE_DURATION : SURGE_DURATION * end;
}

/**
 * The window's offset at `t` (max's timeline): a tremble that builds up before the hatch, one hard
 * jolt as the core hatches, then stillness.
 */
export function surgeShake(t: number, level: SurgeLevel): [number, number] {
  'worklet';
  if (level.tremble <= 0) return [0, 0];
  let amp: number;
  let speed: number;
  if (t >= SURGE_SHAKE_START && t < SURGE_BLOOM) {
    const build = (t - SURGE_SHAKE_START) / (SURGE_BLOOM - SURGE_SHAKE_START);
    amp = SURGE_SHAKE * level.tremble * build * build;
    speed = 260;
  } else if (level.hatch && t >= SURGE_BLOOM && t < SURGE_BLOOM + SURGE_JOLT) {
    const after = (t - SURGE_BLOOM) / SURGE_JOLT;
    amp = SURGE_SHAKE * level.tremble * SURGE_JOLT_GAIN * (1 - after) ** 2;
    speed = 200;
  } else {
    return [0, 0];
  }
  // Two detuned waves per axis read as a rumble, not a wobble.
  const k = t * speed;
  return [amp * (0.6 * Math.sin(k) + 0.4 * Math.sin(k * 2.3 + 1)), amp * (0.6 * Math.sin(k * 1.3 + 2) + 0.4 * Math.sin(k * 2.9))];
}

export function surgePerimeter(w: number, h: number, r: number): number {
  'worklet';
  return 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;
}

export function surgePoint(w: number, h: number, r: number, along: number): [number, number] {
  'worklet';
  const sideW = w - 2 * r;
  const sideH = h - 2 * r;
  const arc = (Math.PI / 2) * r;
  const length = surgePerimeter(w, h, r);
  let d = (((along + sideW / 2) % length) + length) % length;
  if (d < sideW) return [r + d, 0];
  d -= sideW;
  if (d < arc) {
    const a = d / r;
    return [w - r + r * Math.sin(a), r - r * Math.cos(a)];
  }
  d -= arc;
  if (d < sideH) return [w, r + d];
  d -= sideH;
  if (d < arc) {
    const a = d / r;
    return [w - r + r * Math.cos(a), h - r + r * Math.sin(a)];
  }
  d -= arc;
  if (d < sideW) return [w - r - d, h];
  d -= sideW;
  if (d < arc) {
    const a = d / r;
    return [r - r * Math.sin(a), h - r + r * Math.cos(a)];
  }
  d -= arc;
  if (d < sideH) return [0, h - r - d];
  d -= sideH;
  const a = d / r;
  return [r - r * Math.cos(a), r - r * Math.sin(a)];
}

export function surgeEaseOut(t: number): number {
  'worklet';
  return 1 - (1 - t) ** 3;
}

export function surgeEaseInOut(t: number): number {
  'worklet';
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export function surgeBump(t: number, start: number, peak: number, end: number): number {
  'worklet';
  if (t <= start || t >= end) return 0;
  if (t < peak) return surgeEaseOut((t - start) / (peak - start));
  return 1 - surgeEaseInOut((t - peak) / (end - peak));
}

export interface SurgePlay {
  run: number;
  level: SurgeLevel;
}

let runs = 0;
let playing: SurgePlay | null = null;
const listeners = new Set<() => void>();

function publish(next: SurgePlay | null): void {
  playing = next;
  for (const listener of [...listeners]) listener();
}

export function playSurge(name: string): void {
  const level = surgeLevel(name);
  if (!level) return;
  runs += 1;
  publish({ run: runs, level });
}

export function endSurge(run: number): void {
  if (playing?.run === run) publish(null);
}

export function surgeNow(): SurgePlay | null {
  return playing;
}

export function subscribeSurge(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
