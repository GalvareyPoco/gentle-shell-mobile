import { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import {
  endSurge,
  subscribeSurge,
  surgeBump,
  surgeDuration,
  surgeEaseInOut,
  surgeEaseOut,
  surgeEnd,
  surgeLapEnd,
  surgeNow,
  surgePerimeter,
  surgePoint,
  surgeShake,
  SURGE_BLOOM,
  SURGE_COMET_FADE,
  SURGE_CORE_FADE,
  SURGE_FLARE_ALONE,
  SURGE_INSET,
  SURGE_LAP_END,
  SURGE_RADIUS,
  SURGE_SHAKE_START,
  type SurgeLevel,
  type SurgePlay,
} from '../controls/surge';
import { rose, rosePath } from '../controls/surgeRose';
import { colors } from '../theme';
import { useStyle } from '../theme/appearance';
import { springCurve } from '../theme/motion';

const ARect = Animated.createAnimatedComponent(Rect);
const ACircle = Animated.createAnimatedComponent(Circle);
const APath = Animated.createAnimatedComponent(Path);
const AG = Animated.createAnimatedComponent(G);

/** The surge playing (null when none, or none may play) and its timeline on max's scale. */
export interface Surge {
  play: SurgePlay | null;
  t: SharedValue<number>;
}

export function useSurge(): Surge {
  const now = useSyncExternalStore(subscribeSurge, surgeNow, surgeNow);
  const reduced = useReducedMotion();
  const still = useStyle().sceneMotion === 'still';
  const play = now && !reduced && !still ? now : null;
  const t = useSharedValue(0);
  useEffect(() => {
    if (!now) return;
    const timer = setTimeout(() => endSurge(now.run), surgeDuration(now.level));
    return () => clearTimeout(timer);
  }, [now]);
  // The run's timer dies with its host: a run still playing then ends with it, never replaying on the next mount.
  useEffect(
    () => () => {
      const left = surgeNow();
      if (left) endSurge(left.run);
    },
    [],
  );
  useEffect(() => {
    if (!play) return;
    t.value = 0;
    t.value = withTiming(surgeEnd(play.level), { duration: surgeDuration(play.level), easing: Easing.linear });
    return () => cancelAnimation(t);
  }, [play, t]);
  return { play, t };
}

/** The shell moves in place while the surge trembles and jolts. */
export function useSurgeShake({ play, t }: Surge) {
  const level = play?.level ?? null;
  return useAnimatedStyle(() => {
    if (!level) return { transform: [{ translateX: 0 }, { translateY: 0 }] };
    const [dx, dy] = surgeShake(t.value, level);
    return { transform: [{ translateX: dx }, { translateY: dy }] };
  }, [level]);
}

/** `#rrggbb` as hue (deg), saturation and lightness (0..1). */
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

function hex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** The petal, the spark (its hue at 0.9, 0.93) and the wine (0.7 × saturation, 0.4 × lightness). */
export function surgePalette(petal: string): { petal: string; spark: string; wine: string } {
  const [h, s, l] = hslOf(petal);
  return { petal, spark: hex(h, 0.9, 0.93), wine: hex(h, s * 0.7, l * 0.4) };
}

/** The window's measures the paint works in. */
export interface Frame {
  w: number;
  h: number;
  ox: number;
  oy: number;
  cx: number;
  cy: number;
  /** The comet's run along the edge. */
  length: number;
  lapEnd: number;
}

// The marks drawn, and how far apart.
const TRAIL = 24;
const TRAIL_STEP = (180 * 4) / TRAIL;
const PIXEL = 10;
const SHED = 30;
const SHED_LIFE = 0.09;
const MOTES = 18;
const SPARKS = 28;
const SOFT = 'url(#surge-soft)';

/** The smallest radius a soft glow gets. */
export const SOFT_MIN_R = 0.5;

/** A soft glow's radius, never below `SOFT_MIN_R` (0, negatives, NaN and infinities become it). */
export function softR(r: number): number {
  'worklet';
  return Number.isFinite(r) && r > SOFT_MIN_R ? r : SOFT_MIN_R;
}

/** The measures the paint works in for a window `width` × `height` at `level`. */
export function surgeFrame(width: number, height: number, level: SurgeLevel): Frame {
  const w = width - 2 * SURGE_INSET;
  const h = height - 2 * SURGE_INSET;
  return { w, h, ox: SURGE_INSET, oy: SURGE_INSET, cx: SURGE_INSET + w / 2, cy: SURGE_INSET + h / 2, length: surgePerimeter(w, h, SURGE_RADIUS) * level.lap, lapEnd: surgeLapEnd(level) };
}

function head(t: number, f: Frame): number {
  'worklet';
  return surgeEaseInOut(Math.min(1, Math.max(0, t / f.lapEnd))) * f.length;
}
function cometFade(t: number, f: Frame): number {
  'worklet';
  return 1 - Math.min(1, Math.max(0, (t - f.lapEnd) / SURGE_COMET_FADE));
}

export function SurgeLayer({ surge }: { surge: Surge }) {
  const window = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const { play, t } = surge;
  if (!play) return null;
  const { width, height } = size ?? window;
  const level = play.level;
  const f = surgeFrame(width, height, level);
  const drawable = f.w > 2 * SURGE_RADIUS && f.h > 2 * SURGE_RADIUS;
  const palette = surgePalette(colors.petal);
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);
  return (
    <View
      testID="effort-surge"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      onLayout={(e: LayoutChangeEvent) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {drawable ? (
        <>
          <Svg key={play.run} width={width} height={height} style={StyleSheet.absoluteFill}>
            <Defs>
              <RadialGradient id="surge-soft" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={palette.petal} stopOpacity={1} />
                <Stop offset="1" stopColor={palette.petal} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <LitLine t={t} f={f} color={palette.petal} glow />
            <LitLine t={t} f={f} color={palette.petal} />
            {range(SHED).map((i) => (
              <Shed key={`s${i}`} i={i} t={t} f={f} palette={palette} />
            ))}
            {range(TRAIL).map((i) => (i % 3 === 0 ? <TrailGlow key={`g${i}`} i={i} t={t} f={f} /> : null))}
            {range(TRAIL).map((i) => (
              <Trail key={`t${i}`} i={i} t={t} f={f} palette={palette} />
            ))}
            <Head t={t} f={f} spark={palette.spark} />
            {level.flare ? <Flare t={t} f={f} level={level} color={palette.petal} /> : null}
            {level.tremble > 0 ? range(MOTES).map((i) => <Mote key={`m${i}`} i={i} t={t} f={f} palette={palette} />) : null}
            {level.tremble > 0 ? <Core t={t} f={f} level={level} spark={palette.spark} /> : null}
            {level.hatch ? <Hatch t={t} f={f} width={width} height={height} palette={palette} /> : null}
            {level.rose ? <Halo t={t} f={f} /> : null}
            {level.hatch ? range(SPARKS).map((i) => <Burst key={`b${i}`} i={i} t={t} f={f} palette={palette} />) : null}
          </Svg>
          {level.rose ? <Rose t={t} f={f} color={palette.petal} /> : null}
        </>
      ) : null}
    </View>
  );
}

/** The round-cornered edge, clockwise from the middle of the top side, as `surgePoint` walks it. */
function edgePath(f: Frame): string {
  const r = SURGE_RADIUS;
  const [x0, y0, x1, y1] = [f.ox, f.oy, f.ox + f.w, f.oy + f.h];
  return `M${x0 + f.w / 2} ${y0}H${x1 - r}A${r} ${r} 0 0 1 ${x1} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 1 ${x1 - r} ${y1}H${x0 + r}A${r} ${r} 0 0 1 ${x0} ${y1 - r}V${y0 + r}A${r} ${r} 0 0 1 ${x0 + r} ${y0}Z`;
}

/** 1. The path the comet covered stays lit: its 4 px line and the 14 px glow around it. */
function LitLine({ t, f, color, glow }: { t: SharedValue<number>; f: Frame; color: string; glow?: boolean }) {
  const total = surgePerimeter(f.w, f.h, SURGE_RADIUS);
  const props = useAnimatedProps(() => {
    const fade = cometFade(t.value, f);
    // The wave of light along it, as its average and a shimmer over time.
    const wave = 0.5 + 0.5 * Math.sin(-t.value * 70);
    return { strokeDashoffset: total - head(t.value, f), opacity: fade * (glow ? 0.12 + 0.06 * wave : 0.6 + 0.25 * wave) };
  });
  return <APath d={edgePath(f)} fill="none" stroke={color} strokeWidth={glow ? 14 : 4} strokeLinecap="round" strokeDasharray={[total, total]} animatedProps={props} />;
}

/** The trail's pixel `i` from the head: white, then rose, then wine; smaller and fainter behind. */
function Trail({ i, t, f, palette }: { i: number; t: SharedValue<number>; f: Frame; palette: ReturnType<typeof surgePalette> }) {
  const k = 1 - i / TRAIL;
  const color = k > 0.94 ? palette.spark : k > 0.45 ? palette.petal : palette.wine;
  const side = PIXEL * (0.3 + 0.7 * k);
  const props = useAnimatedProps(() => {
    const along = head(t.value, f) - i * TRAIL_STEP;
    if (along < 0) return { x: 0, y: 0, opacity: 0 };
    const [x, y] = surgePoint(f.w, f.h, SURGE_RADIUS, along);
    return { x: f.ox + x - side / 2, y: f.oy + y - side / 2, opacity: k ** 1.6 * cometFade(t.value, f) };
  });
  return <ARect width={side} height={side} fill={color} animatedProps={props} />;
}

/** A soft glow's animated props: where it is, its radius (never below `SOFT_MIN_R`) and how much shows. */
export interface SoftProps {
  cx?: number;
  cy?: number;
  r: number;
  opacity: number;
}

export function trailGlowProps(i: number, t: number, f: Frame): SoftProps {
  'worklet';
  const k = 1 - i / TRAIL;
  const r = softR((PIXEL * (0.3 + 0.7 * k) * 3.2) / 2);
  const along = head(t, f) - i * TRAIL_STEP;
  if (along < 0) return { cx: 0, cy: 0, r, opacity: 0 };
  const [x, y] = surgePoint(f.w, f.h, SURGE_RADIUS, along);
  return { cx: f.ox + x, cy: f.oy + y, r, opacity: 0.22 * k ** 1.6 * cometFade(t, f) };
}

/** Every third trail pixel's soft glow. */
function TrailGlow({ i, t, f }: { i: number; t: SharedValue<number>; f: Frame }) {
  const props = useAnimatedProps(() => trailGlowProps(i, t.value, f));
  return <ACircle r={trailGlowProps(i, 0, f).r} fill={SOFT} animatedProps={props} />;
}

export function headHaloProps(t: number, f: Frame): SoftProps {
  'worklet';
  const [x, y] = surgePoint(f.w, f.h, SURGE_RADIUS, head(t, f));
  return { cx: f.ox + x, cy: f.oy + y, r: softR((130 * (1 + 0.15 * Math.sin(t * 90))) / 2), opacity: 0.45 * cometFade(t, f) };
}

export function headGlowProps(t: number, f: Frame): SoftProps {
  'worklet';
  const [x, y] = surgePoint(f.w, f.h, SURGE_RADIUS, head(t, f));
  return { cx: f.ox + x, cy: f.oy + y, r: softR(17), opacity: 0.6 * cometFade(t, f) };
}

/** The comet's head: a pulsing halo, a glow and a white-hot pixel. */
function Head({ t, f, spark }: { t: SharedValue<number>; f: Frame; spark: string }) {
  const halo = useAnimatedProps(() => headHaloProps(t.value, f));
  const glow = useAnimatedProps(() => headGlowProps(t.value, f));
  const dot = useAnimatedProps(() => {
    const [x, y] = surgePoint(f.w, f.h, SURGE_RADIUS, head(t.value, f));
    return { x: f.ox + x - 4.5, y: f.oy + y - 4.5, opacity: cometFade(t.value, f) };
  });
  return (
    <>
      <ACircle r={headHaloProps(0, f).r} fill={SOFT} animatedProps={halo} />
      <ACircle r={headGlowProps(0, f).r} fill={SOFT} animatedProps={glow} />
      <ARect width={9} height={9} fill={spark} animatedProps={dot} />
    </>
  );
}

/** A spark the head sheds, drifting toward the middle and fading. */
function Shed({ i: j, t, f, palette }: { i: number; t: SharedValue<number>; f: Frame; palette: ReturnType<typeof surgePalette> }) {
  // The desktop's index, spread across its 90 so the pseudo-random kicks stay its own.
  const i = j * 3 + (j % 3);
  const color = i % 3 === 0 ? palette.spark : palette.petal;
  const side = i % 4 === 0 ? 4 : 3;
  const props = useAnimatedProps(() => {
    const born = (i / 90) * f.lapEnd;
    const age = (t.value - born) / SHED_LIFE;
    const fade = cometFade(t.value, f);
    if (age < 0 || age >= 1 || fade <= 0) return { x: 0, y: 0, opacity: 0 };
    const [px, py] = surgePoint(f.w, f.h, SURGE_RADIUS, surgeEaseInOut(Math.min(1, Math.max(0, born / f.lapEnd))) * f.length);
    const sx = f.ox + px;
    const sy = f.oy + py;
    const vx = f.cx - sx;
    const vy = f.cy - sy;
    const norm = Math.max(1, Math.hypot(vx, vy));
    const dx = vx / norm;
    const dy = vy / norm;
    const kick = (((i * 29) % 13) / 13 - 0.5) * 0.8;
    const travel = (26 + ((i * 41) % 23) * 1.6) * surgeEaseOut(age);
    return { x: sx + (dx - dy * kick) * travel - side / 2, y: sy + (dy + dx * kick) * travel - side / 2, opacity: (1 - age) * fade };
  });
  return <ARect width={side} height={side} fill={color} animatedProps={props} />;
}

/** 2. The lap closes and the edge flares, beating with the tremble until the hatch. */
function Flare({ t, f, level, color }: { t: SharedValue<number>; f: Frame; level: SurgeLevel; color: string }) {
  const tremble = level.tremble;
  const props = useAnimatedProps(() => {
    const end = tremble > 0 ? SURGE_BLOOM + 0.1 : SURGE_LAP_END + 0.04 + SURGE_FLARE_ALONE;
    const flare = surgeBump(t.value, SURGE_LAP_END - 0.04, SURGE_LAP_END + 0.04, end);
    const beat = tremble > 0 && t.value >= SURGE_SHAKE_START && t.value < SURGE_BLOOM ? 0.75 + 0.25 * Math.sin(t.value * 120) : 1;
    return { opacity: flare * beat };
  });
  return (
    <AG animatedProps={props}>
      {(
        [
          [22, 0.06],
          [12, 0.12],
          [6, 0.25],
          [2, 0.9],
        ] as const
      ).map(([width, alpha]) => (
        <Rect key={width} x={f.ox} y={f.oy} width={f.w} height={f.h} rx={SURGE_RADIUS} fill="none" stroke={color} strokeOpacity={alpha} strokeWidth={width} />
      ))}
    </AG>
  );
}

/** 3. Energy spirals into the core while the window shakes. */
function Mote({ i: j, t, f, palette }: { i: number; t: SharedValue<number>; f: Frame; palette: ReturnType<typeof surgePalette> }) {
  const i = j * 2;
  const color = i % 4 === 0 ? palette.spark : palette.petal;
  const props = useAnimatedProps(() => {
    if (t.value < SURGE_SHAKE_START || t.value >= SURGE_BLOOM) return { x: 0, y: 0, opacity: 0 };
    const build = (t.value - SURGE_SHAKE_START) / (SURGE_BLOOM - SURGE_SHAKE_START);
    const delay = (((i * 7) % 36) / 36) * 0.6;
    const p = Math.min(1, Math.max(0, (build - delay) / 0.4));
    if (p <= 0 || p >= 1) return { x: 0, y: 0, opacity: 0 };
    const angle = (i / 36) * Math.PI * 2 + p * 2.4;
    const r = Math.min(f.w, f.h) * 0.48 * (1 - surgeEaseInOut(p));
    return { x: f.cx + Math.cos(angle) * r - 2, y: f.cy + Math.sin(angle) * r - 2, opacity: 0.3 + 0.7 * p };
  });
  return <ARect width={4} height={4} fill={color} animatedProps={props} />;
}

/**
 * The core's outer glow at `t`: it swells and pulses, and without the hatch dims; out of its beat
 * it hides at the smallest radius.
 */
export function coreOuterProps(t: number, hatch: boolean): SoftProps {
  'worklet';
  if (t >= SURGE_SHAKE_START && t < SURGE_BLOOM) {
    const build = (t - SURGE_SHAKE_START) / (SURGE_BLOOM - SURGE_SHAKE_START);
    const core = 6 + 34 * build * build;
    const pulse = 1 + 0.18 * Math.sin(t * 140) * build;
    return { r: softR((core * 4 * pulse) / 2), opacity: 0.3 + 0.3 * build };
  }
  const dim = (t - SURGE_BLOOM) / SURGE_CORE_FADE;
  if (!hatch && dim >= 0 && dim < 1) {
    const left = 1 - surgeEaseOut(dim);
    return { r: softR((160 * left) / 2), opacity: 0.6 * left };
  }
  return { r: SOFT_MIN_R, opacity: 0 };
}

/** The core's inner glow at `t`; out of its beat it hides at the smallest radius. */
export function coreInnerProps(t: number, hatch: boolean): SoftProps {
  'worklet';
  if (t >= SURGE_SHAKE_START && t < SURGE_BLOOM) {
    const build = (t - SURGE_SHAKE_START) / (SURGE_BLOOM - SURGE_SHAKE_START);
    const core = 6 + 34 * build * build;
    const pulse = 1 + 0.18 * Math.sin(t * 140) * build;
    return { r: softR((core * pulse) / 2), opacity: 0.6 + 0.35 * build };
  }
  const dim = (t - SURGE_BLOOM) / SURGE_CORE_FADE;
  if (!hatch && dim >= 0 && dim < 1) {
    const left = 1 - surgeEaseOut(dim);
    return { r: softR((40 * left) / 2), opacity: 0.95 * left };
  }
  return { r: SOFT_MIN_R, opacity: 0 };
}

/** The core: it swells and pulses, and without the hatch dims where it is. */
function Core({ t, f, level, spark }: { t: SharedValue<number>; f: Frame; level: SurgeLevel; spark: string }) {
  const hatch = level.hatch;
  const outer = useAnimatedProps(() => coreOuterProps(t.value, hatch));
  const inner = useAnimatedProps(() => coreInnerProps(t.value, hatch));
  const dot = useAnimatedProps(() => {
    if (t.value < SURGE_SHAKE_START || t.value >= SURGE_BLOOM) return { x: 0, y: 0, width: 0, height: 0, opacity: 0 };
    const build = (t.value - SURGE_SHAKE_START) / (SURGE_BLOOM - SURGE_SHAKE_START);
    const side = (6 + 34 * build * build) * 0.35;
    return { x: f.cx - side / 2, y: f.cy - side / 2, width: side, height: side, opacity: 0.9 };
  });
  return (
    <>
      <ACircle cx={f.cx} cy={f.cy} r={SOFT_MIN_R} fill={SOFT} animatedProps={outer} />
      <ACircle cx={f.cx} cy={f.cy} r={SOFT_MIN_R} fill={SOFT} animatedProps={inner} />
      <ARect fill={spark} animatedProps={dot} />
    </>
  );
}

/** 4. The hatch: a flash across the window and a shockwave ring. */
function Hatch({ t, f, width, height, palette }: { t: SharedValue<number>; f: Frame; width: number; height: number; palette: ReturnType<typeof surgePalette> }) {
  const flash = useAnimatedProps(() => ({ opacity: 0.32 * surgeBump(t.value, SURGE_BLOOM - 0.005, SURGE_BLOOM + 0.01, SURGE_BLOOM + 0.09) }));
  return (
    <>
      <ARect x={0} y={0} width={width} height={height} fill={palette.spark} animatedProps={flash} />
      {(
        [
          [18, 0.12],
          [6, 0.35],
          [2, 0.9],
        ] as const
      ).map(([stroke, alpha]) => (
        <Wave key={stroke} t={t} f={f} stroke={stroke} alpha={alpha} color={palette.petal} />
      ))}
    </>
  );
}

function Wave({ t, f, stroke, alpha, color }: { t: SharedValue<number>; f: Frame; stroke: number; alpha: number; color: string }) {
  const props = useAnimatedProps(() => {
    const wave = (t.value - SURGE_BLOOM) / 0.22;
    if (wave < 0 || wave >= 1) return { r: 0, opacity: 0 };
    return { r: Math.hypot(f.w, f.h) * 0.55 * surgeEaseOut(wave), opacity: alpha * (1 - wave) };
  });
  return <ACircle cx={f.cx} cy={f.cy} fill="none" stroke={color} strokeWidth={stroke} animatedProps={props} />;
}

function roseShown(t: number): number {
  'worklet';
  if (t < SURGE_BLOOM) return 0;
  if (t < SURGE_BLOOM + 0.03) return (t - SURGE_BLOOM) / 0.03;
  if (t < 0.88) return 1;
  return 1 - surgeEaseInOut(Math.min(1, (t - 0.88) / 0.12));
}

export function roseHaloProps(t: number, f: Frame): SoftProps {
  'worklet';
  const full = Math.min(f.w, f.h) * 0.46;
  const grow = springCurve(Math.min(1, Math.max(0, (t - SURGE_BLOOM) / 0.16)));
  return { r: softR((full * (0.35 + 0.65 * grow) * 0.8) / 2), opacity: 0.3 * roseShown(t) };
}

function Halo({ t, f }: { t: SharedValue<number>; f: Frame }) {
  const props = useAnimatedProps(() => roseHaloProps(t.value, f));
  return <ACircle cx={f.cx} cy={f.cy} r={roseHaloProps(0, f).r} fill={SOFT} animatedProps={props} />;
}

/** 5. The rose bursts out of the hatch, overshooting and settling on the spring, then holds and fades. */
function Rose({ t, f, color }: { t: SharedValue<number>; f: Frame; color: string }) {
  const art = rose();
  const full = Math.min(f.w, f.h) * 0.46;
  const dot = full / art.height;
  const [width, height] = [art.width * dot, full];
  const [d] = useState(() => rosePath());
  const style = useAnimatedStyle(() => {
    const grow = springCurve(Math.min(1, Math.max(0, (t.value - SURGE_BLOOM) / 0.16)));
    return { opacity: roseShown(t.value), transform: [{ scale: 0.35 + 0.65 * grow }] };
  });
  return (
    <Animated.View testID="effort-surge-rose" style={[styles.rose, { left: f.cx - width / 2, top: f.cy - height / 2, width, height }, style]}>
      <Svg width={width} height={height} viewBox={`0 0 ${art.width} ${art.height}`}>
        <Path d={d} fill={color} />
      </Svg>
    </Animated.View>
  );
}

/** 6. Sparks shower out of the hatch and fall a little as they fade. */
function Burst({ i: j, t, f, palette }: { i: number; t: SharedValue<number>; f: Frame; palette: ReturnType<typeof surgePalette> }) {
  const i = j * 2 + (j % 2);
  const side = i % 3 === 0 ? 5 : 3;
  const color = i % 2 === 0 ? palette.spark : palette.petal;
  const props = useAnimatedProps(() => {
    const burst = (t.value - SURGE_BLOOM) / (1 - SURGE_BLOOM);
    if (burst < 0 || burst >= 1) return { x: 0, y: 0, opacity: 0 };
    const jitter = ((i * 37) % 11) / 11 - 0.5;
    const angle = (i / 56) * Math.PI * 2 + jitter * 0.35;
    const speed = 0.45 + (((i * 53) % 17) / 17) * 0.55;
    const r = Math.min(f.w, f.h) * 0.55 * (0.1 + 0.9 * surgeEaseOut(burst) * speed);
    const fall = 90 * burst * burst;
    return { x: f.cx + Math.cos(angle) * r - side / 2, y: f.cy + Math.sin(angle) * r + fall - side / 2, opacity: (1 - burst) ** 1.3 };
  });
  return <ARect width={side} height={side} fill={color} animatedProps={props} />;
}

const styles = StyleSheet.create({
  rose: { position: 'absolute' },
});
