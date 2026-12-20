#!/usr/bin/env node
// Scene benchmark: each animated theme's scene page in headless Chromium at a phone's size with the
// CPU throttled. Usage: node scripts/scenes/bench.mjs [--seconds 8] [--throttle 4] [--only
// jellyfish,petals] [--rev <git rev>] [--json out.json]

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..', '..');
const requireApp = createRequire(path.join(APP, 'package.json'));
const ts = requireApp('typescript');

function options(argv) {
  const o = { seconds: 8, throttle: 4, motion: 'smooth', scale: 'middle', only: null, breakdown: false, json: null, chromium: null, warmup: 2, software: false, profile: false, rev: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === '--seconds') o.seconds = Number(v());
    else if (a === '--throttle') o.throttle = Number(v());
    else if (a === '--motion') o.motion = v();
    else if (a === '--scale') o.scale = v();
    else if (a === '--only') o.only = v().split(',').filter(Boolean);
    else if (a === '--breakdown') o.breakdown = true;
    else if (a === '--json') o.json = v();
    else if (a === '--chromium') o.chromium = v();
    else if (a === '--warmup') o.warmup = Number(v());
    else if (a === '--software') o.software = true;
    else if (a === '--profile') o.profile = true;
    else if (a === '--rev') o.rev = v();
    else throw new Error(`unknown option ${a}`);
  }
  return o;
}

const cache = new Map();
const sources = new Map();
function resolveFrom(dir, spec) {
  const base = path.resolve(dir, spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  throw new Error(`cannot resolve ${spec} from ${dir}`);
}
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const text = sources.get(file) ?? fs.readFileSync(file, 'utf8');
  if (file.endsWith('.json')) {
    module.exports = JSON.parse(text);
    return module.exports;
  }
  const js = ts.transpileModule(text, { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.React } }).outputText;
  const local = (spec) => (spec.startsWith('.') ? load(resolveFrom(path.dirname(file), spec)) : requireApp(spec));
  new Function('require', 'module', 'exports', js)(local, module, module.exports);
  return module.exports;
}

function findChromium(given) {
  if (given) return given;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    try {
      const found = execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (found) return found;
    } catch {
    }
  }
  const pw = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(pw)) {
    for (const dir of fs.readdirSync(pw).filter((d) => d.startsWith('chromium')).sort().reverse()) {
      for (const rel of ['chrome-linux/chrome', 'chrome-linux/headless_shell', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
        const p = path.join(pw, dir, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  throw new Error('no local Chromium found (chromium, chromium-browser, google-chrome, ~/.cache/ms-playwright)');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(binary, scratch, software) {
  const profile = path.join(scratch, 'profile');
  fs.mkdirSync(profile);
  // A phone's WebView paints its canvas on the GPU: the page thread records the draw calls and the
  // GPU rasterizes them.
  const gpu = software ? ['--disable-gpu'] : ['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'];
  const child = spawn(binary, [
    '--headless=new', ...gpu, `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps',
    '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--allow-file-access-from-files', 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) await sleep(50);
  if (!fs.existsSync(portFile)) throw new Error('Chromium did not open its DevTools port');
  const [port] = fs.readFileSync(portFile, 'utf8').split('\n');
  return { child, port: Number(port) };
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.waiters = [];
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) reject(new Error(`${m.error.message}`));
        else resolve(m.result);
      } else if (m.method) {
        this.waiters = this.waiters.filter((w) => !(w.method === m.method && (w.resolve(m.params), true)));
      }
    };
    this.open = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  once(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const w = { method, resolve };
      this.waiters.push(w);
      setTimeout(() => reject(new Error(`timed out waiting for ${method}`)), timeout);
    });
  }
  close() {
    this.ws.close();
  }
}

function instrument(drop) {
  return `(() => {
  const B = window.__bench = { msgs: [], cbs: [], paints: [], sig: 0, prev: null, changed: [], clears: 0, frames: 0, ops: [0,0,0,0,0,0,0,0,0], shapes: 0, sampled: 0, glowArea: 0, gradArea: 0, on: false };
  Object.defineProperty(window, 'ReactNativeWebView', { value: { postMessage: (m) => B.msgs.push(m) } });
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    const t0 = performance.now(), c0 = B.clears;
    try { cb(ts); } finally { if (B.on && B.clears !== c0) B.cbs.push(performance.now() - t0); }
  });
  const P = CanvasRenderingContext2D.prototype;
  const clear = P.clearRect;
  P.clearRect = function () {
    const now = performance.now();
    if (B.prev !== null && B.on) { B.paints.push(now); if (B.sig !== B.prev) B.changed.push(now); }
    B.prev = B.sig; B.sig = 0; B.clears++;
    return clear.apply(this, arguments);
  };
  // What a painting shows, as a number: every position drawn at, every glyph and every color set, in order.
  const mix = (v) => { B.sig = (B.sig * 31 + v) % 1e12; };
  // A cheap mark of a string (this runs for every color set): its length and a few of its characters, where colors differ.
  const text = (s) => { const n = s.length; return n * 1e6 + (s.charCodeAt(n - 2) | 0) * 1e4 + (s.charCodeAt(n - 4) | 0) * 100 + (s.charCodeAt(n >> 1) | 0) + (s.charCodeAt(6) | 0) * 0.01; };
  for (const name of ['fillRect', 'fillText', 'arc', 'moveTo', 'lineTo', 'roundRect']) {
    const f = P[name], at = name === 'fillText' ? 1 : 0;
    if (!f) continue;
    P[name] = function () {
      mix(arguments[at] * 7 + arguments[at + 1]);
      if (at) mix(text(String(arguments[0])));
      return f.apply(this, arguments);
    };
  }
  for (const name of ['fillStyle', 'strokeStyle']) {
    const d = Object.getOwnPropertyDescriptor(P, name);
    Object.defineProperty(P, name, { ...d, set(v) { if (typeof v === 'string') mix(text(v)); else mix(1); d.set.call(this, v); } });
  }
  const DROP = ${JSON.stringify(drop ?? 0)};
  let api;
  Object.defineProperty(window, '__api', {
    configurable: true,
    get: () => api,
    set: (v) => {
      const frame = v.frame, out = v.out;
      let copy = new Float64Array(0), n = 0;
      v.frame = function () {
        n = frame.apply(this, arguments);
        B.frames++;
        if (B.on && B.frames % 4 === 0) {
          const b = out(), dpr = window.devicePixelRatio || 1, W = innerWidth, H = innerHeight;
          B.sampled++; B.shapes += n;
          for (let k = 0; k < n; k++) {
            const i = k * 10, op = b[i];
            if (op >= 1 && op <= 8) B.ops[op]++;
            if (op === 4) { const r = b[i + 3]; const w = Math.min(W, b[i + 1] + r) - Math.max(0, b[i + 1] - r), h = Math.min(H, b[i + 2] + r) - Math.max(0, b[i + 2] - r); if (w > 0 && h > 0 && b[i + 5] > 0) B.glowArea += w * h * dpr * dpr; }
            if (op === 5) { const w = Math.min(W, b[i + 1] + b[i + 3]) - Math.max(0, b[i + 1]), h = Math.min(H, b[i + 2] + b[i + 4]) - Math.max(0, b[i + 2]); if (w > 0 && h > 0) B.gradArea += w * h * dpr * dpr; }
          }
        }
        return n;
      };
      if (DROP) v.out = function () {
        const b = out();
        if (copy.length < n * 10) copy = new Float64Array(b.length);
        copy.set(b.subarray(0, n * 10));
        for (let k = 0; k < n; k++) if (copy[k * 10] === DROP) copy[k * 10] = 0;
        return copy;
      };
      api = v;
    },
  });
})();`;
}

const OPS = ['', 'rect', 'ellipse', 'glyph', 'glow', 'gradient', 'line', 'path', 'pathgrad'];
const pct = (xs, q) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

async function runOne(browser, port, scratch, theme, html, o, drop) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find((t) => t.id === targetId);
  const page = new Cdp(target.webSocketDebuggerUrl);
  await page.open;
  try {
    await page.send('Page.enable');
    await page.send('Performance.enable', { timeDomain: 'threadTicks' });
    await page.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.6, mobile: true });
    await page.send('Emulation.setCPUThrottlingRate', { rate: o.throttle });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: instrument(drop) });
    const file = path.join(scratch, `${theme.file}.html`);
    fs.writeFileSync(file, html);
    const loaded = page.once('Page.loadEventFired');
    await page.send('Page.navigate', { url: pathToFileURL(file).href });
    await loaded;
    await sleep(o.warmup * 1000);
    const metric = async () => Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    await page.send('Runtime.evaluate', { expression: 'window.__bench.on = true; window.__bench.msgs.length = 0; 0' });
    if (o.profile && !drop) {
      await page.send('Profiler.enable');
      await page.send('Profiler.setSamplingInterval', { interval: 200 });
      await page.send('Profiler.start');
    }
    const before = await metric(), began = Date.now();
    await sleep(o.seconds * 1000);
    const after = await metric(), wall = (Date.now() - began) / 1000;
    let top = null;
    if (o.profile && !drop) {
      const { profile } = await page.send('Profiler.stop');
      top = hottest(profile);
    }
    const { result } = await page.send('Runtime.evaluate', { expression: 'window.__bench.on = false; JSON.stringify(window.__bench)', returnByValue: true });
    const b = JSON.parse(result.value);
    const msgs = b.msgs.map((m) => JSON.parse(m));
    const error = msgs.find((m) => m.type === 'error');
    const stats = msgs.filter((m) => m.type === 'stats');
    const frame = stats.length ? stats.reduce((s, m) => s + m.average * m.frames, 0) / Math.max(1, stats.reduce((s, m) => s + m.frames, 0)) : NaN;
    const total = stats.length ? stats.reduce((s, m) => s + m.totalAverage * m.frames, 0) / Math.max(1, stats.reduce((s, m) => s + m.frames, 0)) : NaN;
    const period = 1000 / ({ fluid: 60, smooth: 20, calm: 12, still: 12 }[o.motion] ?? 20);
    const gaps = [];
    for (let i = 1; i < b.changed.length; i++) gaps.push(b.changed[i] - b.changed[i - 1]);
    const dropped = gaps.reduce((s, g) => s + Math.max(0, Math.round(g / period) - 1), 0);
    const busy = (after.TaskDuration - before.TaskDuration) / wall;
    return {
      theme: theme.name, scene: theme.scene, error: error ? error.message : null,
      fps: b.changed.length / wall, draws: b.paints.length / wall, dropped, gap95: pct(gaps, 0.95),
      p50: pct(b.cbs, 0.5), p95: pct(b.cbs, 0.95),
      frame, paint: total - frame, interval: stats.length ? stats[stats.length - 1].interval : NaN,
      busy, busyPerPaint: b.paints.length ? ((after.TaskDuration - before.TaskDuration) * 1000) / b.paints.length : NaN,
      shapes: b.sampled ? b.shapes / b.sampled : 0,
      ops: Object.fromEntries(b.ops.map((c, i) => [OPS[i], b.sampled ? c / b.sampled : 0]).filter(([k, v]) => k && v > 0)),
      glowMpx: b.sampled ? b.glowArea / b.sampled / 1e6 : 0, gradMpx: b.sampled ? b.gradArea / b.sampled / 1e6 : 0,
      top,
    };
  } finally {
    page.close();
    await browser.send('Target.closeTarget', { targetId });
  }
}

function hottest(profile) {
  const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  let total = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const n = byId.get(profile.samples[i]), f = n.callFrame;
    const key = `${f.functionName || '(anonymous)'}${f.lineNumber >= 0 && f.url ? `:${f.lineNumber + 1}` : ''}`;
    if (f.functionName === '(idle)') continue;
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0));
    total += dt[i] ?? 0;
  }
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${Math.round((v / Math.max(total, 1)) * 100)}%`);
}

const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
function table(rows, ref) {
  const head = ['theme', 'fps', 'draws/s', 'drop', 'gap95', 'p50', 'p95', 'frame', 'paint', 'busy%', 'shapes', 'glowMpx', 'gradMpx', 'vs koi/aurora fps'];
  const lines = [head.join(' | ')];
  for (const r of rows) {
    lines.push([r.theme, f1(r.fps), f1(r.draws), r.dropped, Math.round(r.gap95), f1(r.p50), f1(r.p95), f1(r.frame), f1(r.paint), f1(r.busy * 100), Math.round(r.shapes), f1(r.glowMpx), f1(r.gradMpx), ref ? `${Math.round((r.fps / ref) * 100)}%` : '-'].join(' | ') + (r.error ? ` | ERROR ${r.error}` : ''));
  }
  return lines.join('\n');
}

async function main() {
  const o = options(process.argv.slice(2));
  if (o.rev) {
    const page = path.join(APP, 'src/scenes/page.ts');
    const rel = path.relative(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: APP, encoding: 'utf8' }).trim(), page);
    sources.set(page, execFileSync('git', ['show', `${o.rev}:${rel}`], { cwd: APP, encoding: 'utf8', maxBuffer: 1 << 26 }));
  }
  const scenes = load(path.join(APP, 'src/scenes/index.ts'));
  const { scenePage, SCENE_FONT_FAMILY } = scenes;
  const { parseBackdrop } = load(path.join(APP, 'src/theme/backdrop.ts'));
  const { EXAMPLE_THEMES } = load(path.join(APP, 'src/theme/themes/examples.generated.ts'));
  const themes = EXAMPLE_THEMES.map((t) => ({ name: t.name, file: t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), json: t, backdrop: parseBackdrop(t) }))
    .filter((t) => t.backdrop && t.backdrop.scene)
    .map((t) => ({ ...t, scene: t.backdrop.scene }))
    .filter((t) => !o.only || o.only.includes(t.file) || o.only.includes(t.scene));
  const binary = findChromium(o.chromium);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gn-scene-bench-'));
  const { child, port } = await launch(binary, scratch, o.software);
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = new Cdp(version.webSocketDebuggerUrl);
  await browser.open;
  const gpuInfo = (await browser.send('SystemInfo.getInfo')).gpu;
  const canvas2d = gpuInfo.featureStatus['2d_canvas'];
  const device = (gpuInfo.devices[0] && gpuInfo.devices[0].deviceString) || 'none';
  console.log(`# ${version.Browser} (${binary}); canvas ${canvas2d} (${device}); 412x915 @2.6, CPU ${o.throttle}x, ${o.motion}, scale ${o.scale}, ${o.seconds} s each after ${o.warmup} s; page.ts ${o.rev ?? 'working tree'}`);
  const rows = [];
  try {
    for (const t of themes) {
      // The app's page, as SceneBackdrop makes it (g.theme: the colors a scene reads; only `accent` is read by any).
      const json = t.json;
      const html = scenePage({
        name: t.scene, code: scenes.sceneSource(t.scene),
        theme: { bg: json.bg ?? '#000000', text: json.text ?? '#ffffff', muted: json.muted ?? json.text ?? '#888888', accent: json.accent ?? '#ffffff', info: json.accent ?? '#ffffff', success: '#8fca62', warning: '#f2a541', danger: '#ff5f5f', light: false },
        motion: o.motion, moving: true, speed: t.backdrop.speed, cell: t.backdrop.cell, cellScale: o.scale,
        fontFamily: `"${SCENE_FONT_FAMILY}", monospace`, sky: t.backdrop.sky, veil: t.backdrop.veil,
      });
      const row = await runOne(browser, port, scratch, t, html, o, 0);
      if (o.breakdown) {
        row.cost = {};
        for (const [name, count] of Object.entries(row.ops)) {
          if (count < 1) continue;
          const op = OPS.indexOf(name);
          const without = await runOne(browser, port, scratch, t, html, o, op);
          row.cost[name] = row.busyPerPaint - without.busyPerPaint;
        }
      }
      rows.push(row);
      const mix = Object.entries(row.ops).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
      const cost = row.cost ? ' | cost/paint ms: ' + Object.entries(row.cost).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') : '';
      console.log(`  ${row.theme}: ${f1(row.fps)} fps, p95 ${f1(row.p95)} ms, busy ${f1(row.busy * 100)} % | ${mix}${cost}${row.error ? ` | ERROR ${row.error}` : ''}`);
      if (row.top) console.log(`    busiest (self time, page busy only): ${row.top.join(', ')}`);
    }
  } finally {
    browser.close();
    child.kill('SIGTERM');
    await sleep(300);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  const ref = ['koi-pond', 'aurora'].map((s) => rows.find((r) => r.scene === s)).filter(Boolean);
  const refFps = ref.length ? Math.min(...ref.map((r) => r.fps)) : null;
  console.log('');
  console.log(table(rows, refFps));
  if (o.json) fs.writeFileSync(o.json, JSON.stringify({ options: o, browser: version.Browser, canvas2d, device, rows }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
