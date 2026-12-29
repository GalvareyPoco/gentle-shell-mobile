import { KIT_JS } from '../../scenes/kit.generated';
import { SCENE_LIMITS, SCENE_RUNTIME_JS, scenePage, type ScenePageOptions } from '../../scenes/page';

export interface KitApi {
  pick(): boolean;
  frame(w: number, h: number, t: number, cell: number, image: null): number;
  out(): Float64Array;
  points(): Float64Array;
  pointCount(): number;
  setTheme(theme: unknown): void;
}

export function kitApi(scene: string, into: Record<string, unknown> = {}): KitApi {
  new Function('globalThis', `const __MAX_SHAPES = ${SCENE_LIMITS.shapes}, __MAX_POINTS = ${SCENE_LIMITS.points};\n${KIT_JS}\n{${scene}\n}`)(into);
  return into.__api as KitApi;
}

export function kitFrame(scene: string, w = 400, h = 300, t = 1) {
  const api = kitApi(scene);
  if (!api.pick()) throw new Error('no scene');
  api.setTheme({ bg: '#000000', accent: '#f095c8' });
  const n = api.frame(w, h, t, 22, null);
  const out = api.out();
  const commands: number[][] = [];
  for (let k = 0; k < n; k++) commands.push(Array.from(out.subarray(k * 10, k * 10 + 10)));
  return { api, n, commands, points: api.points(), pairs: api.pointCount() };
}

export interface Drawn {
  call: string;
  args: unknown[];
  fillStyle?: unknown;
  strokeStyle?: unknown;
  lineWidth?: number;
  font?: string;
  textBaseline?: string;
}

export interface FakeGradient {
  kind: 'linear' | 'radial';
  args: number[];
  stops: [number, string][];
  addColorStop(offset: number, color: string): void;
}

export const FAKE_ASCENT = 0.75;
export const FAKE_DESCENT = 0.25;

export function fakeContext() {
  const calls: Drawn[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
  };
  const record = (call: string, drawn: boolean) =>
    (...args: unknown[]) => {
      const entry: Drawn = { call, args };
      if (drawn) Object.assign(entry, { fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, font: ctx.font, textBaseline: ctx.textBaseline });
      calls.push(entry);
    };
  ctx.measureText = () => {
    const size = Number(/([\d.]+)px/.exec(String(ctx.font))?.[1] ?? 10);
    return { width: size * 0.6, fontBoundingBoxAscent: size * FAKE_ASCENT, fontBoundingBoxDescent: size * FAKE_DESCENT };
  };
  for (const name of ['beginPath', 'moveTo', 'lineTo', 'arcTo', 'arc', 'rect', 'closePath', 'setTransform', 'clearRect']) ctx[name] = record(name, false);
  for (const name of ['fill', 'fillRect', 'stroke', 'fillText']) ctx[name] = record(name, true);
  const gradient = (kind: 'linear' | 'radial') => (...args: number[]) => {
    const g: FakeGradient = { kind, args, stops: [], addColorStop: (o, c) => void g.stops.push([o, c]) };
    return g;
  };
  ctx.createLinearGradient = gradient('linear');
  ctx.createRadialGradient = gradient('radial');
  return { ctx, calls, drawn: () => calls.filter((c) => ['fill', 'fillRect', 'stroke', 'fillText'].includes(c.call)) };
}

export interface RuntimeParts {
  paint(ctx: unknown, cmds: ArrayLike<number>, n: number, pts: ArrayLike<number>, pairs: number, family: string): void;
  pace(cost: number, limit: { period: number; share: number }): number;
  paceOf(motion: string): { period: number; share: number };
  slack(interval: number): number;
  sceneStep(interval: number, elapsed: number): number;
  color(hex: number, alpha: number): string;
  start(): void;
  tweenOf(motion: string, name: string): { every: number; pace: { period: number; share: number } } | null;
  tweening(tween: { every: number; pace: { period: number; share: number } } | null, work: number, was: boolean): boolean;
  steps(op: number, slot: number): boolean;
  sameShapes(before: PageFrame, cmds: Float64Array, n: number, pts: Float64Array, pairs: number): boolean;
  tweenFrame(from: PageFrame, to: PageFrame, u: number, rosefall: boolean): { cmds: Float64Array; n: number; pts: Float64Array; pairs: number };
  shownAt(frames: PageFrame[], shown: number): [PageFrame, PageFrame | null, number] | null;
  cellFor(scale: string, width: number, cell: number): number;
}

export interface PageFrame {
  cmds: Float64Array;
  n: number;
  pts: Float64Array;
  pairs: number;
  w: number;
  h: number;
  follows: boolean;
  at: number;
}

function settingsOf(html: string): string {
  return /<script type="application\/json" id="gn-scene">([\s\S]*?)<\/script>/.exec(html)![1];
}

export const PAGE_DEFAULTS: ScenePageOptions = {
  name: 'test',
  code: '',
  theme: { bg: '#000000', text: '#ffffff', accent: '#f095c8' },
  motion: 'smooth',
  moving: true,
  speed: 1,
  cell: 22,
  fontFamily: 'monospace',
};

export function runPage(
  code: string,
  options: Partial<ScenePageOptions> & { cost?: (t: number) => number; paintCost?: number | ((n: number) => number); fonts?: { load(font: string): Promise<unknown> } } = {},
) {
  const html = scenePage({ ...PAGE_DEFAULTS, ...options, code });
  if (!html) throw new Error('not embeddable');
  let now = 1000;
  const timers: { id: number; at: number; fn: () => void }[] = [];
  let frames: (() => void)[] = [];
  let nextId = 1;
  const posted: Record<string, unknown>[] = [];
  const raw: string[] = [];
  const listeners: Record<string, ((e?: unknown) => void)[]> = {};
  const fake = fakeContext();
  if (options.paintCost) {
    const clear = fake.ctx.clearRect as (...args: unknown[]) => void;
    const paintCost = options.paintCost;
    let painted = 0;
    fake.ctx.clearRect = (...args: unknown[]) => {
      now += typeof paintCost === 'function' ? paintCost(painted++) : paintCost;
      clear(...args);
    };
  }
  const canvas = { width: 0, height: 0, getContext: () => fake.ctx };
  const window: Record<string, unknown> = {
    innerWidth: 400,
    innerHeight: 800,
    devicePixelRatio: 2,
    ReactNativeWebView: { postMessage: (m: string) => (raw.push(m), posted.push(JSON.parse(m))) },
    addEventListener: (type: string, fn: () => void) => void (listeners[type] ??= []).push(fn),
  };
  const docListeners: (() => void)[] = [];
  const document = {
    fonts: options.fonts,
    getElementById: (id: string) => (id === 'gn-scene' ? { textContent: settingsOf(html) } : id === 'scene' ? canvas : null),
    addEventListener: (type: string, fn: () => void) => void (type === 'DOMContentLoaded' && docListeners.push(fn)),
  };
  const performance = { now: () => now };
  const setTimeout = (fn: () => void, delay: number) => {
    const id = nextId++;
    timers.push({ id, at: now + Math.max(0, delay), fn });
    return id;
  };
  const clearTimeout = (id: number) => {
    const i = timers.findIndex((t) => t.id === id);
    if (i >= 0) timers.splice(i, 1);
  };
  const requestAnimationFrame = (fn: () => void) => void frames.push(fn);
  const parts = new Function('window', 'document', 'performance', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', SCENE_RUNTIME_JS)(
    window,
    document,
    performance,
    setTimeout,
    clearTimeout,
    requestAnimationFrame,
  ) as RuntimeParts;
  const times: number[] = [];
  const clock: number[] = [];
  const cells: number[] = [];
  try {
    const api = kitApi(code, window);
    const frame = api.frame.bind(api);
    api.frame = (w, h, t, cell, image) => {
      times.push(t);
      clock.push(now);
      cells.push(cell);
      now += options.cost ? options.cost(t) : 1;
      return frame(w, h, t, cell, image);
    };
  } catch (e) {
    for (const fn of listeners.error ?? []) fn({ message: `Uncaught ${String(e)}`, lineno: 0 });
  }
  const runFrames = () => {
    const due = frames;
    frames = [];
    for (const fn of due) fn();
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      runFrames();
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      if (next.at > now) now = next.at;
      next.fn();
    }
    if (now < end) now = end;
  };
  const load = () => {
    for (const fn of docListeners) fn();
  };
  return {
    html,
    window,
    parts,
    posted,
    raw,
    times,
    clock,
    cells,
    canvas,
    fake,
    timers,
    load,
    advance,
    now: () => now,
    control: (m: unknown) => (window.__gn as (m: unknown) => void)(m),
    resize: (w: number, h: number) => {
      window.innerWidth = w;
      window.innerHeight = h;
      for (const fn of listeners.resize ?? []) fn();
    },
    fireError: (e: { message: string; lineno: number }) => {
      for (const fn of listeners.error ?? []) fn(e);
    },
  };
}
