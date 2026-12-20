import { SCENE_FONT_BOLD_WOFF2, SCENE_FONT_FAMILY, SCENE_FONT_REGULAR_WOFF2 } from './font.generated';
import { KIT_JS } from './kit.generated';
import { SCENE_ERROR_LIMIT, SCENE_MESSAGE_LIMIT } from './messages';

export const SCENE_LIMITS = { shapes: 12_000, points: 1 << 17 } as const;

export const SCENE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src data:; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";

export type SceneMotionId = 'fluid' | 'smooth' | 'calm' | 'still';

export const SCENE_CELL_SCALES = ['desktop', 'middle', 'fixed22'] as const;
export type SceneCellScale = (typeof SCENE_CELL_SCALES)[number];

export interface ScenePageOptions {
  name: string;
  code: string;
  theme: Record<string, string | boolean>;
  motion: SceneMotionId;
  moving: boolean;
  speed: number;
  cell: number;
  cellScale?: SceneCellScale;
  fontFamily: string;
  sky?: readonly string[];
  veil?: number;
}

export const SCENE_RUNTIME_JS = String.raw`
var opts = JSON.parse(document.getElementById('gn-scene').textContent);
// backdrop/mod.rs Motion::pace: frames a second and the share of the page thread a scene's frames and paintings may take.
// The desktop's (the scene alone; its window paints elsewhere): fluid [60, 0.5], smooth [20, 0.04], calm and still [12, 0.04].
// The phone paints on this thread, so Smooth takes 0.25 here; the rest are the desktop's.
var PACES = { fluid: [60, 0.5], smooth: [20, 0.25], calm: [12, 0.04], still: [12, 0.04] };
// scene.rs SLOWEST, SLACK, scene_step's MIN_CAP, FRAME_BUDGET, MAX_FAILURES (ms).
var SLOWEST = 4000, SLACK = 5, MIN_CAP = 250, BUDGET = 500, MAX_FAILURES = 3;
// The longest one painting of the canvas may take (ms) before it counts as a failed frame.
var PAINT_LIMIT = 2000;
var STATS_EVERY = 5000, ERROR_LIMIT = ${SCENE_ERROR_LIMIT}, MESSAGE_LIMIT = ${SCENE_MESSAGE_LIMIT};
// mod.rs Motion::tween: how often the window draws, and the frames a second and share the scene computes at meanwhile.
// The desktop's: fluid [60, 15, 0.08], smooth [20, 8, 0.03]. Here Smooth's tween takes Smooth's own 0.25: the page's
// draws between frames count against it, and with less a tweened scene would be drawn less often than an untweened one.
// And it computes at Smooth's own 20: at 8 a scene whose frames follow only now and then (petals, jellyfish)
// switched between 8 frames a second, held, and 20, and jumped 110 ms back and forth as the delay changed with them.
var TWEENS = { fluid: [60, 15, 0.08], smooth: [20, 20, 0.25] };
// A tween that computes as often as it draws moves between frames only while the scene is clearly too slow to be
// drawn as computed (its frame and painting over the share would space frames more than SLOW_FROM draw gaps apart),
// and stops once they would come within SLOW_UNTIL of it: near the edge a scene drawn as computed, a little under
// the draw rate, is steadier than one moved between frames that follow only now and then (snow-cabin).
var SLOW_FROM = 1.3, SLOW_UNTIL = 1.1, SLOW_FRAMES = 10;
// How much each kept frame weighs in followed, and the least it may fall to (see judge).
var FOLLOW_WEIGHT = 0.1, FOLLOW_MIN = 0.8;
// Rain cells come and go: a chance match doesn't identify the same drops, so these keep the motion's own pace.
var UNTWEENED = { 'context-rain': true, 'heavy-rain-forest': true };
// The cell scales: the width (px) across which the theme's cell gives the composition; kit.js's minimum and cap.
var CELL_WIDTHS = { desktop: 1440, middle: 700 }, CELL_MIN = 8, CELL_CAP = 22;
// The glyph font's faces, loaded before the first frame; a second at most.
var FONT_FACES = ['13px "${SCENE_FONT_FAMILY}"', 'bold 13px "${SCENE_FONT_FAMILY}"'], FONT_WAIT = 1000;

function paceOf(motion) {
  var p = PACES[motion] || PACES.smooth;
  return { period: 1000 / p[0], share: p[1] };
}
// scene.rs pace: cost / share, between the period and 4 s.
function pace(cost, limit) {
  var hi = Math.max(SLOWEST, limit.period), v = cost / limit.share;
  return v < limit.period ? limit.period : v > hi ? hi : v;
}
function slack(interval) { return Math.min(SLACK, interval / 16); }
function tweenOf(motion, name) {
  var t = UNTWEENED[name] === true ? null : TWEENS[motion];
  return t ? { every: 1000 / t[0], pace: { period: 1000 / t[1], share: t[2] } } : null;
}
// Whether the page moves between frames with tween t, for a scene whose frame and painting take work ms
// (was: whether it did after the frame before). A tween that computes slower than it draws (Fluid's) always does;
// one that computes at its draw rate (Smooth's) only while the scene is too slow to be drawn as computed.
function tweening(t, work, was) {
  if (!t) return false;
  if (t.pace.period > t.every) return true;
  return work / t.pace.share > t.every * (was ? SLOW_UNTIL : SLOW_FROM);
}
// The kit's cell for a screen width: fixed22 (or anything else) keeps the theme's cell.
function cellFor(scale, width, cell) {
  var across = scale === 'desktop' || scale === 'middle' ? CELL_WIDTHS[scale] : 0;
  if (!across) return cell;
  var c = Math.round(cell * width / across);
  return c < CELL_MIN ? CELL_MIN : c > CELL_CAP ? CELL_CAP : c;
}
// scene.rs scene_step: one frame's scene time, capped.
function sceneStep(interval, elapsed) { return Math.min(elapsed, Math.max(MIN_CAP, interval + slack(interval))); }

// ── The painter: mod.rs paint_run, on a canvas 2D context ──
function unit(a) { return a > 1 ? 1 : a > 0 ? a : 0; }
// mod.rs color: (hex as u32) & 0xffffff, alpha clamped.
// A frame names the same few colors over and over (an ASCII scene's cells: a
// palette's squares and glyphs): each string is made once and kept, up to
// COLORS_KEPT of them (then the memory starts again).
var COLORS_KEPT = 4096, colors = new Map(), colorsKept = 0;
function color(hex, alpha) {
  var v = hex > 0 ? (hex >= 4294967295 ? 4294967295 : Math.floor(hex)) : 0;
  v = v % 16777216;
  var a = unit(alpha), byAlpha = colors.get(v), text = byAlpha === undefined ? undefined : byAlpha.get(a);
  if (text !== undefined) return text;
  if (colorsKept >= COLORS_KEPT) { colors.clear(); colorsKept = 0; byAlpha = undefined; }
  if (byAlpha === undefined) { byAlpha = new Map(); colors.set(v, byAlpha); }
  text = 'rgba(' + (v >> 16) + ',' + ((v >> 8) & 255) + ',' + (v & 255) + ',' + a + ')';
  byAlpha.set(a, text);
  colorsKept += 1;
  return text;
}
// A quad with its corners rounded (GPUI's corner_radii), as one path: the
// canvas's own rounded rectangle where it has one (one call instead of six;
// the same circular corners), else traced with arcs.
function rounded(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (!(r > 0)) { ctx.rect(x, y, w, h); return; }
  if (typeof ctx.roundRect === 'function') { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
// GPUI's linear_gradient over a box: angle in degrees, 180 = top to bottom.
function linear(ctx, x, y, w, h, angle, from, to) {
  var a = angle * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
  var half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2, cx = x + w / 2, cy = y + h / 2;
  var g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  return g;
}
// mod.rs glow_picture: 28 stacked discs of alpha × 0.085, the alpha in 64 steps.
var GLOW_STOPS = 14;
function glow(ctx, x, y, r, hex, alpha) {
  var level = Math.round(unit(alpha) * 64);
  if (level === 0 || !(r > 0)) return;
  var each = (level / 64) * 0.085, g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (var j = 0; j <= GLOW_STOPS; j++) {
    var d = j / GLOW_STOPS, discs = Math.min(28 * (1 - d) + 1, 28);
    g.addColorStop(d, color(hex, 1 - Math.pow(1 - each, discs)));
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
// mod.rs subpaths: a path command's pairs from start, each run ending with
// a NaN pair (its second number 1 when it closes). A command pointing past
// the points draws nothing. Returns the bounds of what it traced, or null.
function trace(ctx, pts, pairs, start, count, closeAll) {
  var s = start > 0 ? Math.floor(start) : 0, c = count > 0 ? Math.floor(count) : 0;
  if (s + c > pairs) return null;
  var box = null, from = s;
  ctx.beginPath();
  function flush(end, closed) {
    if (end - from < 2) return;
    for (var p = from; p < end; p++) {
      var x = pts[2 * p], y = pts[2 * p + 1];
      if (p === from) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      if (!box) box = [x, y, x, y];
      else { if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x > box[2]) box[2] = x; if (y > box[3]) box[3] = y; }
    }
    if (closed || closeAll) ctx.closePath();
  }
  for (var p = s; p < s + c; p++) {
    if (pts[2 * p] !== pts[2 * p]) { flush(p, pts[2 * p + 1] !== 0); from = p + 1; }
  }
  flush(s + c, false);
  return box;
}

// (ascent − descent) / 2 of the font in force: the font's box, else the size's usual 0.8 and 0.2.
function baseline(ctx, size) {
  var m = ctx.measureText ? ctx.measureText('M') : null;
  var a = m && m.fontBoundingBoxAscent, d = m && m.fontBoundingBoxDescent;
  if (!(a >= 0) || !(d >= 0)) { a = size * 0.8; d = size * 0.2; }
  return (a - d) / 2;
}

// A glyph's text, made once per code point (an ASCII scene draws the same few hundred).
var characters = new Map();
function character(code) {
  var text = characters.get(code);
  if (text === undefined) { text = String.fromCodePoint(code); if (characters.size < COLORS_KEPT) characters.set(code, text); }
  return text;
}

/** Paint n commands of cmds (10 numbers each) with the path points pts (pairs of them usable). */
function paint(ctx, cmds, n, pts, pairs, family) {
  ctx.textAlign = 'center';
  // mod.rs paint_run: the baseline at y + (ascent − descent) / 2 of the font's box.
  ctx.textBaseline = 'alphabetic';
  // lyon's defaults, which GPUI's PathBuilder keeps: butt caps, miter joins, limit 4.
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;
  // A color is handed to the canvas (which parses it) only when it differs
  // from the one in force: fillNow and strokeNow, null after a gradient.
  var font = '', lift = 0, fillNow = null, strokeNow = null, s;
  for (var k = 0; k < n; k++) {
    var i = k * 10, op = cmds[i];
    if (op === 1) {
      // rect: x, y, w, h, radius, color, alpha
      if (!(cmds[i + 7] >= 0.005) || !(cmds[i + 3] > 0) || !(cmds[i + 4] > 0)) continue;
      if ((s = color(cmds[i + 6], cmds[i + 7])) !== fillNow) ctx.fillStyle = fillNow = s;
      if (cmds[i + 5] > 0) { rounded(ctx, cmds[i + 1], cmds[i + 2], cmds[i + 3], cmds[i + 4], cmds[i + 5]); ctx.fill(); }
      else ctx.fillRect(cmds[i + 1], cmds[i + 2], cmds[i + 3], cmds[i + 4]);
    } else if (op === 2) {
      // ellipse: x, y, rx, ry, color, alpha; GPUI draws it as a quad with corners of min(rx, ry)
      if (!(cmds[i + 6] >= 0.005) || !(cmds[i + 3] > 0) || !(cmds[i + 4] > 0)) continue;
      var rx = cmds[i + 3], ry = cmds[i + 4];
      if ((s = color(cmds[i + 5], cmds[i + 6])) !== fillNow) ctx.fillStyle = fillNow = s;
      rounded(ctx, cmds[i + 1] - rx, cmds[i + 2] - ry, rx * 2, ry * 2, Math.min(rx, ry));
      ctx.fill();
    } else if (op === 3) {
      // glyph: x (center), y (middle), size, code point, color, alpha, bold
      if (!(cmds[i + 6] >= 0.01)) continue;
      var code = Math.floor(cmds[i + 4]);
      if (!(code >= 0 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff)) continue;
      var size = cmds[i + 3];
      if (size !== size) continue;
      size = size < 4 ? 4 : size > 200 ? 200 : size;
      var f = (cmds[i + 7] !== 0 ? 'bold ' : '') + size + 'px ' + family;
      if (f !== font) { ctx.font = f; font = f; lift = baseline(ctx, size); }
      if ((s = color(cmds[i + 5], cmds[i + 6])) !== fillNow) ctx.fillStyle = fillNow = s;
      ctx.fillText(character(code), cmds[i + 1], cmds[i + 2] + lift);
    } else if (op === 4) {
      // glow: x, y, r, color, alpha
      glow(ctx, cmds[i + 1], cmds[i + 2], cmds[i + 3], cmds[i + 4], cmds[i + 5]);
      fillNow = null;
    } else if (op === 5) {
      // gradient: x, y, w, h, angle, from, to, from alpha, to alpha
      var gx = cmds[i + 1], gy = cmds[i + 2], gw = cmds[i + 3], gh = cmds[i + 4];
      if (!(gw > 0) || !(gh > 0)) continue;
      ctx.fillStyle = linear(ctx, gx, gy, gw, gh, cmds[i + 5], color(cmds[i + 6], cmds[i + 8]), color(cmds[i + 7], cmds[i + 9]));
      fillNow = null;
      ctx.fillRect(gx, gy, gw, gh);
    } else if (op === 6) {
      // line: x1, y1, x2, y2, width, color, alpha
      ctx.lineWidth = Math.max(0.5, cmds[i + 5]);
      if ((s = color(cmds[i + 6], cmds[i + 7])) !== strokeNow) ctx.strokeStyle = strokeNow = s;
      ctx.beginPath();
      ctx.moveTo(cmds[i + 1], cmds[i + 2]);
      ctx.lineTo(cmds[i + 3], cmds[i + 4]);
      ctx.stroke();
    } else if (op === 7) {
      // path: start, count, stroke width (0 fills), color, alpha
      if (!(cmds[i + 5] >= 0.005)) continue;
      var width = cmds[i + 3];
      if (!trace(ctx, pts, pairs, cmds[i + 1], cmds[i + 2], !(width > 0))) continue;
      if (width > 0) {
        ctx.lineWidth = width;
        if ((s = color(cmds[i + 4], cmds[i + 5])) !== strokeNow) ctx.strokeStyle = strokeNow = s;
        ctx.stroke();
      } else {
        if ((s = color(cmds[i + 4], cmds[i + 5])) !== fillNow) ctx.fillStyle = fillNow = s;
        ctx.fill('evenodd');
      }
    } else if (op === 8) {
      // path gradient: start, count, angle, from, to, from alpha, to alpha (over the path's bounds)
      var b = trace(ctx, pts, pairs, cmds[i + 1], cmds[i + 2], true);
      if (!b) continue;
      ctx.fillStyle = linear(ctx, b[0], b[1], b[2] - b[0], b[3] - b[1], cmds[i + 3], color(cmds[i + 4], cmds[i + 6]), color(cmds[i + 5], cmds[i + 7]));
      fillNow = null;
      ctx.fill('evenodd');
    }
  }
}

// ── Between frames: scene.rs tween, same_shapes, steps, shown_at ──
// A frame: its commands and points (copies), the window's size, whether it
// follows the frame before it, and when it was computed.
// The numbers of a command that change in steps: colors, characters, the bold flag, a path's points.
function steps(op, slot) {
  if (op === 1 || op === 6) return slot === 6;
  if (op === 2) return slot === 5;
  if (op === 3) return slot === 4 || slot === 5 || slot === 7;
  if (op === 4) return slot === 4;
  if (op === 5) return slot === 6 || slot === 7;
  if (op === 7) return slot === 1 || slot === 2 || slot === 4;
  if (op === 8) return slot === 1 || slot === 2 || slot === 4 || slot === 5;
  return true;
}
function sameShapes(before, cmds, n, pts, pairs) {
  if (before.n !== n || before.pairs !== pairs) return false;
  var a = before.cmds;
  for (var k = 0; k < n; k++) {
    var i = k * 10, op = a[i];
    if (op !== cmds[i]) return false;
    if ((op === 7 || op === 8) && (a[i + 1] !== cmds[i + 1] || a[i + 2] !== cmds[i + 2])) return false;
  }
  return true;
}
var mixed = { cmds: new Float64Array(0), pts: new Float64Array(0) };
// to moved u (0-1) of the way from from, which it follows; what changes in steps is to's.
function tweenFrame(from, to, u, rosefall) {
  u = u > 1 ? 1 : u > 0 ? u : 0;
  if (mixed.cmds.length < to.n * 10) mixed.cmds = new Float64Array(to.n * 10);
  if (mixed.pts.length < to.pairs * 2) mixed.pts = new Float64Array(to.pairs * 2);
  var c = mixed.cmds, a = from.cmds, b = to.cmds;
  for (var k = 0; k < to.n; k++) {
    var i = k * 10, op = b[i];
    c[i] = op;
    for (var s = 1; s < 10; s++) c[i + s] = steps(op, s) ? b[i + s] : a[i + s] + (b[i + s] - a[i + s]) * u;
  }
  // Subpath ends (NaN, the closed flag) are to's. A rosefall petal that wrapped from the bottom to the top doesn't fly back up.
  var p = mixed.pts, pa = from.pts, pb = to.pts, half = to.h / 2, start = 0;
  for (var j = 0; j <= to.pairs; j++) {
    if (j < to.pairs && pb[2 * j] === pb[2 * j]) continue;
    var keep = rosefall;
    if (keep) for (var q = start; q < j; q++) if (!(pa[2 * q + 1] - pb[2 * q + 1] > half)) { keep = false; break; }
    for (var r = start; r < j; r++) {
      p[2 * r] = keep ? pb[2 * r] : pa[2 * r] + (pb[2 * r] - pa[2 * r]) * u;
      p[2 * r + 1] = keep ? pb[2 * r + 1] : pa[2 * r + 1] + (pb[2 * r + 1] - pa[2 * r + 1]) * u;
    }
    if (j < to.pairs) { p[2 * j] = pb[2 * j]; p[2 * j + 1] = pb[2 * j + 1]; }
    start = j + 1;
  }
  return { cmds: c.subarray(0, to.n * 10), n: to.n, pts: p.subarray(0, to.pairs * 2), pairs: to.pairs };
}
// What frames (oldest first) show at the moment shown: [frame due, next frame or null, how far along].
function shownAt(frames, shown) {
  if (frames.length === 0) return null;
  if (shown <= frames[0].at) return [frames[0], null, 0];
  for (var i = 1; i < frames.length; i++) {
    var from = frames[i - 1], to = frames[i];
    if (shown <= to.at) {
      if (!to.follows) return [from, null, 0];
      var along = (shown - from.at) / Math.max(to.at - from.at, 1e-3);
      return [from, to, Math.min(along, 1)];
    }
  }
  return [frames[frames.length - 1], null, 0];
}

// ── The bridge: three messages out, one in ──
var bridge = window.ReactNativeWebView;
// A message over the app's cap is dropped there: an error's text is cut until it fits.
function fit(m) {
  var text = JSON.stringify(m);
  while (text.length > MESSAGE_LIMIT && typeof m.message === 'string' && m.message.length > 0) {
    m.message = m.message.slice(0, m.message.length - Math.max(1, Math.ceil((text.length - MESSAGE_LIMIT) / 6)));
    text = JSON.stringify(m);
  }
  return text;
}
function send(m) { try { bridge.postMessage(fit(m)); } catch (e) {} }
function describe(e) {
  var text;
  try { text = String(e); } catch (x) { text = 'the scene threw'; }
  return text.length > ERROR_LIMIT ? text.slice(0, ERROR_LIMIT) : text;
}

var running = false, stopped = false, loadError = null;
// A load error (the kit's or the scene's), with the scene's own line.
window.addEventListener('error', function (e) {
  if (running || loadError !== null) return;
  var line = e && e.lineno >= opts.sceneLine ? ' (line ' + (e.lineno - opts.sceneLine + 1) + ')' : '';
  loadError = describe((e && e.message) || 'the scene did not load') + line;
});

var motion = PACES[opts.motion] ? opts.motion : 'smooth', moving = opts.moving === true;
Object.defineProperty(window, '__gn', {
  value: function (m) {
    if (!m || m.type !== 'set') return;
    if (typeof m.motion === 'string' && PACES[m.motion]) motion = m.motion;
    if (typeof m.moving === 'boolean') moving = m.moving;
    if (resting) wake();
  },
  writable: false,
  configurable: false,
});

// ── The loop: scene.rs run ──
var api = null, canvas = null, ctx = null, timer = null, turn = 0, resting = false;
// cost: the scene's frame (as the desktop times it); painting: one painting of the canvas; both averaged.
// paintedSince: the paintings since the last frame was noted (the page thread's work for it, with its own).
// standIn: painting is a painting that sized the canvas, until a steady one replaces it.
var time = 0, last = 0, cost = 0, painting = 0, standIn = false, paintedSince = 0, interval = 0, failures = 0, drawn = null;
var stats = { frames: 0, sum: 0, worst: 0, totalSum: 0, totalWorst: 0, since: 0, sent: false };
// The latest frame and the two before it (scene.rs Latest), kept while the page may move between them.
var latest = null, earlier = [], showTimer = null, showTurn = 0;
var rosefall = opts.name === 'rosefall';

function moves() { return moving && motion !== 'still' && opts.speed > 0; }
// mod.rs layer: the tween, only while the scene moves (and, at a tween that computes at its draw rate, only while
// the scene is too slow for it: slow, judged once a frame, see tweening and judge).
// followed: how steadily the frames kept while slow follow one another (1 each that does, 0 each that doesn't,
// averaged); unsteady once it falls under FOLLOW_MIN: a scene whose frames follow only now and then (snow-cabin)
// is drawn as computed from then on, as moving between them would hold a frame at each one that doesn't.
var slow = false, slowFor = 0, followed = 1, unsteady = false;
function tweenNow() {
  var t = moves() ? tweenOf(motion, opts.name) : null;
  return t && (t.pace.period > t.every || slow) ? t : null;
}
// After each frame: slow starts after SLOW_FRAMES frames in a row too slow to be drawn as computed (a painting
// that ran long once, a collection, doesn't switch it), and stops at the first frame fast enough again.
function judge() {
  var t = moves() ? tweenOf(motion, opts.name) : null;
  var over = !unsteady && tweening(t, cost + painting, slow);
  slowFor = over ? slowFor + 1 : 0;
  var was = slow;
  slow = over && (slow || slowFor >= SLOW_FRAMES);
  if (slow && !was) followed = 1;
}
// scene.rs Latest::ticking: the page moves between frames while a recent one follows the one before it.
function ticking() {
  if (!tweenNow() || !latest) return false;
  if (latest.follows) return true;
  for (var i = 0; i < earlier.length; i++) if (earlier[i].follows) return true;
  return false;
}
function keep(cmds, n, pts, pairs, W, H, at) {
  var follows = latest !== null && latest.w === W && latest.h === H && sameShapes(latest, cmds, n, pts, pairs);
  if (slow && latest !== null) {
    followed = followed * (1 - FOLLOW_WEIGHT) + (follows ? FOLLOW_WEIGHT : 0);
    if (followed < FOLLOW_MIN) { unsteady = true; slow = false; }
  }
  if (latest) { earlier.push(latest); if (earlier.length > 2) earlier.shift(); }
  latest = { cmds: Float64Array.from(cmds.subarray(0, n * 10)), n: n, pts: Float64Array.from(pts.subarray(0, pairs * 2)), pairs: pairs, w: W, h: H, follows: follows, at: at };
}
function forget() { latest = null; earlier = []; }
// Size the canvas to the window and paint one frame's commands, timing it (the page thread's, as the scene's frame is).
// A painting that sized the canvas (the first one, and the first after a
// resize) carries a new backing store: it counts in the frame's total and
// against the limit, but not in the average the pace follows. The first
// one only stands in for the average until the first steady painting,
// which then seeds it (otherwise a slow first painting held a calm scene at the slowest pace for about 24 s).
function present(cmds, n, pts, pairs, W, H) {
  var began = performance.now();
  var dpr = window.devicePixelRatio || 1, pw = Math.round(W * dpr), ph = Math.round(H * dpr);
  var sized = canvas.width !== pw || canvas.height !== ph;
  if (sized) { canvas.width = pw; canvas.height = ph; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  paint(ctx, cmds, n, pts, pairs, opts.fontFamily);
  var took = performance.now() - began;
  if (!sized) {
    painting = painting === 0 || standIn ? took : (painting * 7 + took) / 8;
    standIn = false;
  } else if (painting === 0) {
    painting = took;
    standIn = true;
  }
  paintedSince += took;
  if (took > PAINT_LIMIT) throw new Error('the painting took longer than ' + PAINT_LIMIT + ' ms');
}
function presentFrame(f) { present(f.cmds, f.n, f.pts, f.pairs, window.innerWidth, window.innerHeight); }
// The page's own draw between frames: a painting that fails is a failed frame too. False once the page stopped.
function showFrame(f) {
  try {
    presentFrame(f);
  } catch (e) {
    failures += 1;
    if (failures >= MAX_FAILURES) { stop(e); return false; }
  }
  return true;
}
// How often the page draws between frames: the motion's rate, or less often
// when painting takes more than the share the scene's frames leave.
function showEvery(tween) {
  if (!(painting > 0)) return tween.every;
  var left = tween.pace.share - cost / Math.max(interval, 1e-3);
  var every = left > 0 ? painting / left : interval;
  return Math.max(tween.every, Math.min(every, interval));
}
// The page's own draws between frames (mod.rs: request_frame_in(every)), a frame and a half behind the scene.
function scheduleShow(delay) {
  if (showTimer !== null) clearTimeout(showTimer);
  var mine = ++showTurn;
  showTimer = setTimeout(function () {
    showTimer = null;
    requestAnimationFrame(function () { if (mine === showTurn) show(); });
  }, delay > 0 ? delay : 0);
}
// Each draw is due a draw's gap after the one before was due, not after it
// ended: neither a painting's own time nor a scene frame that held the
// thread when it was due is added to the gap (otherwise koi-pond drew 17
// a second instead of 20). A draw more than a gap late starts the count again.
var showDue = 0;
function show() {
  if (stopped) return;
  var began = performance.now(), tween = tweenNow();
  if (!tween || !ticking()) {
    // Back to drawing each frame as computed: the latest one, whole.
    if (latest) showFrame(latest);
    return;
  }
  var frames = earlier.concat([latest]);
  var at = shownAt(frames, performance.now() - interval * 1.5);
  if (at && !showFrame(at[1] ? tweenFrame(at[0], at[1], at[2], rosefall) : at[0])) return;
  var every = showEvery(tween);
  showDue = (showDue > 0 && began - showDue < every ? showDue : began) + every;
  scheduleShow(showDue - performance.now());
}
function schedule(delay) {
  if (timer !== null) clearTimeout(timer);
  var mine = ++turn;
  timer = setTimeout(function () {
    timer = null;
    requestAnimationFrame(function () { if (mine === turn) tick(); });
  }, delay > 0 ? delay : 0);
}
// Scene time doesn't run while it rests.
function wake() {
  if (!running || stopped) return;
  if (resting) last = performance.now();
  resting = false;
  schedule(0);
}
function stop(message) {
  stopped = true;
  if (timer !== null) clearTimeout(timer);
  if (showTimer !== null) clearTimeout(showTimer);
  timer = null;
  showTimer = null;
  send({ type: 'error', message: describe(message) });
}
function round(ms) { return Math.round(ms * 100) / 100; }
// A frame's cost as the desktop times it (spent), and with the paintings since the frame before (total).
function note(spent, total) {
  stats.frames += 1;
  stats.sum += spent;
  stats.totalSum += total;
  if (spent > stats.worst) stats.worst = spent;
  if (total > stats.totalWorst) stats.totalWorst = total;
  var now = performance.now();
  if (!stats.sent || now - stats.since >= STATS_EVERY) {
    send({ type: 'stats', frames: stats.frames, average: round(stats.sum / stats.frames), worst: round(stats.worst), totalAverage: round(stats.totalSum / stats.frames), totalWorst: round(stats.totalWorst), interval: round(interval) });
    stats = { frames: 0, sum: 0, worst: 0, totalSum: 0, totalWorst: 0, since: now, sent: true };
  }
}
// Compute a frame and keep it (scene.rs run: what a frame costs); returns
// what to paint now, or null when the page moves between frames, which
// paints it in turn.
function compute(W, H, now) {
  var n = api.frame(W, H, time, cellFor(opts.cellScale, W, opts.cell), null);
  if (performance.now() - now > BUDGET) throw new Error('the frame took longer than ' + BUDGET + ' ms');
  var cmds = api.out(), pts = api.points(), pairs = Math.min(api.pointCount(), pts.length / 2);
  if (tweenNow()) keep(cmds, n, pts, pairs, W, H, now);
  else forget();
  if (ticking()) { if (showTimer === null) scheduleShow(0); return null; }
  return { cmds: cmds, n: n, pts: pts, pairs: pairs };
}
function tick() {
  if (stopped) return;
  var W = window.innerWidth, H = window.innerHeight, key = W + 'x' + H;
  var started = performance.now(), on = moves();
  var elapsed = sceneStep(interval, started - last);
  last = started;
  // Held still: one frame per size, then rest until the app or a resize wakes it.
  if (W < 1 || H < 1 || (!on && drawn === key)) { resting = true; return; }
  if (on) time += (elapsed / 1000) * opts.speed;
  else if (drawn === null) time = 20; // a still scene shows a moment into it
  var spent = -1;
  try {
    var frame = compute(W, H, started);
    spent = performance.now() - started;
    if (frame) present(frame.cmds, frame.n, frame.pts, frame.pairs, W, H);
    failures = 0;
    drawn = key;
  } catch (e) {
    if (spent < 0) spent = performance.now() - started;
    failures += 1;
    if (failures >= MAX_FAILURES) return stop(e);
  }
  cost = cost === 0 ? spent : (cost * 7 + spent) / 8;
  judge();
  // The page thread's work for a frame: the scene's and a painting's. While the
  // page moves between frames, they keep the tween's slower, steady pace.
  interval = pace(cost + painting, ticking() ? tweenNow().pace : paceOf(motion));
  note(spent, spent + paintedSince);
  paintedSince = 0;
  if (on) schedule(started + interval - slack(interval) - performance.now());
  else if (drawn !== key) schedule(0);
  else resting = true;
}
function start() {
  if (running) return;
  running = true;
  api = window.__api;
  var problem = loadError;
  if (problem === null && !(api && typeof api.pick === 'function')) problem = 'the scene kit did not load';
  if (problem === null) {
    try {
      if (!api.pick()) problem = 'the scene adds nothing to SCENES';
      else api.setTheme(opts.theme);
    } catch (e) {
      problem = e;
    }
  }
  if (problem !== null) return stop(problem);
  canvas = document.getElementById('scene');
  ctx = canvas.getContext('2d');
  send({ type: 'ready', scene: opts.name });
  window.addEventListener('resize', function () { if (!stopped) wake(); });
  fontsThen(function () {
    last = performance.now();
    stats.since = last;
    schedule(0);
  });
}
// The glyph font's faces load before the first frame (a canvas draws with a
// fallback until then, and a still scene draws once), or after FONT_WAIT.
function fontsThen(go) {
  var fonts = document.fonts, gone = false;
  function once() { if (!gone && !stopped) { gone = true; go(); } }
  if (!fonts || typeof fonts.load !== 'function') return once();
  setTimeout(once, FONT_WAIT);
  try {
    Promise.all(FONT_FACES.map(function (f) { return fonts.load(f); })).then(once, once);
  } catch (e) {
    once();
  }
}
document.addEventListener('DOMContentLoaded', start);
return { paint: paint, pace: pace, paceOf: paceOf, slack: slack, sceneStep: sceneStep, color: color, start: start, tweenOf: tweenOf, tweening: tweening, steps: steps, sameShapes: sameShapes, tweenFrame: tweenFrame, shownAt: shownAt, cellFor: cellFor };
`;

export function veilAlpha(veil: number, u: number): number {
  const shoulder = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  return veil * 0.85 * Math.min(shoulder((u - 0.1) / 0.26), shoulder((0.9 - u) / 0.26));
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const pct = (u: number) => `${Math.round(u * 1e6) / 1e4}%`;

function skyStyle(sky: readonly string[]): string | null {
  const colors = sky.filter((c) => HEX.test(c));
  if (colors.length === 0) return null;
  const fill = colors.length === 1 ? colors[0] : `linear-gradient(180deg,${colors.map((c, i) => `${c} ${pct(i / (colors.length - 1))}`).join(',')})`;
  return `#gn-sky{position:fixed;inset:0;background:${fill}}`;
}

function veilStyle(veil: number, bg: unknown): string | null {
  if (!(veil > 0) || typeof bg !== 'string' || !HEX.test(bg)) return null;
  const n = parseInt(bg.slice(1), 16);
  const rgb = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  const at: number[] = [0];
  for (const [from, to] of [
    [0.1, 0.36],
    [0.64, 0.9],
  ]) {
    for (let i = 0; i <= 16; i++) at.push(from + ((to - from) * i) / 16);
    if (from === 0.1) at.push(0.5);
  }
  at.push(1);
  const stops = at.map((u) => `rgba(${rgb},${Math.round(veilAlpha(Math.min(1, veil), u) * 1e4) / 1e4}) ${pct(u)}`);
  return `#gn-veil{position:fixed;inset:0;pointer-events:none;background:linear-gradient(90deg,${stops.join(',')})}`;
}

/** The glyph font's two faces, as `data:` fonts (the only fonts the policy lets in). */
const FONT_FACE_CSS = [
  [400, SCENE_FONT_REGULAR_WOFF2],
  [700, SCENE_FONT_BOLD_WOFF2],
]
  .map(([weight, face]) => `@font-face{font-family:"${SCENE_FONT_FAMILY}";font-weight:${weight};src:url(data:font/woff2;base64,${face}) format("woff2")}`)
  .join('');

/** Whether `code` can sit in an inline script as it is: nothing in it may end the script or open an HTML comment. */
export function embeddable(code: string): boolean {
  return !/<\/script|<!--/i.test(code);
}

export function scenePage(options: ScenePageOptions): string | null {
  if (!embeddable(options.code) || !embeddable(KIT_JS)) return null;
  const sky = skyStyle(options.sky ?? []);
  const veil = veilStyle(options.veil ?? 0, options.theme.bg);
  const before = (sceneLine: number) => {
    const cellScale = SCENE_CELL_SCALES.includes(options.cellScale as SceneCellScale) ? options.cellScale : 'fixed22';
    const settings = { name: options.name, theme: options.theme, motion: options.motion, moving: options.moving, speed: options.speed, cell: options.cell, cellScale, fontFamily: options.fontFamily, sceneLine };
    // JSON in a non-executed script tag; `<` escaped so nothing in it ends the tag.
    const json = JSON.stringify(settings).replace(/</g, '\\u003c');
    return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${SCENE_CSP}">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}${FONT_FACE_CSS}${sky ?? ''}${veil ?? ''}</style>
</head><body>${sky ? '<div id="gn-sky"></div>' : ''}<canvas id="scene"></canvas>${veil ? '<div id="gn-veil"></div>' : ''}
<script type="application/json" id="gn-scene">${json}</script>
<script>(function(){${SCENE_RUNTIME_JS}})();</script>
<script>const __MAX_SHAPES = ${SCENE_LIMITS.shapes}, __MAX_POINTS = ${SCENE_LIMITS.points};</script>
<script>${KIT_JS}</script>
<script>{`;
  };
  const sceneLine = before(0).split('\n').length;
  return `${before(sceneLine)}${options.code}\n}</script>\n</body></html>`;
}

export function sceneCall(control: { type: 'set'; motion: SceneMotionId; moving: boolean }): string {
  return `window.__gn && window.__gn(${JSON.stringify(control)});true;`;
}
