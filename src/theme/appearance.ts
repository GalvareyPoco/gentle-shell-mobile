import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { t } from '../i18n';
import type { KeyValueStorage } from '../machines/store';
import type { Clock } from '../relay/clock';
import { appIconNative, followThemeIcon } from './appIcon';
import { parseBackdrop, type Backdrop } from './backdrop';
import { buildColors, colors, panelEdge } from './colors';
import { readFamily, setInterfaceFamily } from './fonts';
import { derivePalette, palette, parseTheme } from './palette';
import { subscribeTheme, themeChanged, themeNow } from './store';
import { DEFAULT_THEME, themeNamed, THEMES } from './themes';
import { scaleType, type } from './tokens';

export type PanelBorders = 'off' | 'theme' | 'neutral' | 'custom';
export type InputStyle = 'card' | 'bar' | 'prompt' | 'pill' | 'soft';
export type TodoStyle = 'island' | 'chip' | 'line' | 'panel' | 'card' | 'corner' | 'drawer' | 'board';
export type TodoCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type TypingKisses = 'auto' | 'off';
export type Decorations = 'shown' | 'hidden';
export type SceneMotion = 'fluid' | 'smooth' | 'calm' | 'still';
/** The scene page's cell scales (`SCENE_CELL_SCALES` in src/scenes/page.ts). */
export type SceneScale = 'middle' | 'desktop' | 'fixed22';

export const PANEL_BORDERS: readonly PanelBorders[] = ['off', 'theme', 'neutral', 'custom'];
export const INPUT_STYLES: readonly InputStyle[] = ['card', 'bar', 'prompt', 'pill', 'soft'];
export const TODO_STYLES: readonly TodoStyle[] = ['island', 'chip', 'line', 'panel', 'card', 'corner', 'drawer', 'board'];
export const TODO_CORNERS: readonly TodoCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
export const TYPING_KISSES: readonly TypingKisses[] = ['auto', 'off'];
export const DECORATIONS: readonly Decorations[] = ['shown', 'hidden'];
export const SCENE_MOTIONS: readonly SceneMotion[] = ['fluid', 'smooth', 'calm', 'still'];
/** The phone's scene scales, in the page's order. */
export const SCENE_SCALES: readonly SceneScale[] = ['middle', 'desktop', 'fixed22'];

export interface Appearance {
  theme: string;
  interfaceSize: number;
  panelBorders: PanelBorders;
  panelBorderColor: string | null;
  /** A system family (`fonts.ts`), or null: the default. */
  interfaceFont: string | null;
  codeFont: string | null;
  terminalFont: string | null;
  codeFontSize: number;
  terminalFontSize: number;
  inputStyle: InputStyle;
  todoStyle: TodoStyle;
  todoCorner: TodoCorner;
  todoTabProgress: boolean;
  todoToasts: boolean;
  hideThinking: boolean;
  typingKisses: TypingKisses;
  decorations: Decorations;
  sceneMotion: SceneMotion;
  /** How the scenes' ASCII cell follows the screen's width (the phone's own). */
  sceneScale: SceneScale;
  animateWhileWorking: boolean;
  transparency: number;
  opacity: number;
  /** The app icon follows the theme (the phone's own). */
  matchAppIcon: boolean;
}

/** The settings read when drawn (the others are drawn from the theme: `applyAppearance`). */
export const LIVE_KEYS = [
  'inputStyle',
  'todoStyle',
  'todoCorner',
  'todoTabProgress',
  'todoToasts',
  'hideThinking',
  'typingKisses',
  'decorations',
  'sceneMotion',
  'sceneScale',
  'animateWhileWorking',
  'matchAppIcon',
] as const;
export type LiveStyle = Pick<Appearance, (typeof LIVE_KEYS)[number]>;

export const APPEARANCE_KEY = 'gentle-shell-mobile/appearance/v2';
/** Where the first version kept the theme, the size and the borders. */
export const APPEARANCE_V1_KEY = 'gentle-shell-mobile/appearance/v1';
const VERSION = 2;

export const SIZE = { min: 80, max: 150, default: 100, step: 10 } as const;
export const FONT_SIZE = { min: 8, max: 32, default: 13 } as const;
/** Off Linux (`DEFAULT_TRANSPARENCY` 0.6), shown as 0–100 % in steps of 1. */
export const GLASS = { transparency: 0.6, opacity: 0 } as const;

export const DEFAULT_APPEARANCE: Appearance = {
  theme: DEFAULT_THEME,
  interfaceSize: SIZE.default,
  panelBorders: 'neutral',
  panelBorderColor: null,
  interfaceFont: null,
  codeFont: null,
  terminalFont: null,
  codeFontSize: FONT_SIZE.default,
  terminalFontSize: FONT_SIZE.default,
  inputStyle: 'card',
  todoStyle: 'island',
  todoCorner: 'bottom-right',
  // Only a JSON `true` turns them on.
  todoTabProgress: false,
  todoToasts: false,
  hideThinking: false,
  typingKisses: 'auto',
  decorations: 'shown',
  sceneMotion: 'smooth',
  // Recognisable figures on a phone, growing with wider screens.
  sceneScale: 'middle',
  animateWhileWorking: true,
  transparency: GLASS.transparency,
  opacity: GLASS.opacity,
  // Off keeps the rose icon.
  matchAppIcon: true,
};

function readGlass(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}

const clampSize = (percent: number) => Math.min(SIZE.max, Math.max(SIZE.min, Math.round(percent)));

/** The next multiple of the step above. */
export function biggerSize(percent: number): number {
  return clampSize((Math.floor(clampSize(percent) / SIZE.step) + 1) * SIZE.step);
}

/** The previous multiple of the step below. */
export function smallerSize(percent: number): number {
  return clampSize((Math.ceil(clampSize(percent) / SIZE.step) - 1) * SIZE.step);
}

/** Finite and within 8–32, to a tenth of a px; anything else is null. */
export function normalizeFontSize(size: unknown): number | null {
  if (typeof size !== 'number' || !Number.isFinite(size) || size < FONT_SIZE.min || size > FONT_SIZE.max) return null;
  return Math.round(size * 10) / 10;
}

/** A size stepped by the user, kept within 8–32. */
export function clampFontSize(size: number): number {
  return normalizeFontSize(Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, size))) ?? FONT_SIZE.default;
}

/** `#rrggbb` only, kept lower case. */
export function readColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null;
}

function exact<T extends string>(all: readonly T[], value: unknown, fallback: T): T {
  return all.includes(value as T) ? (value as T) : fallback;
}

/** An id among `all` in any case (and, with `trim`, with spaces around it), else `fallback`. */
function loose<T extends string>(all: readonly T[], value: unknown, fallback: T, trim = false): T {
  if (typeof value !== 'string') return fallback;
  const text = (trim ? value.trim() : value).toLowerCase();
  return all.find((id) => id === text) ?? fallback;
}

/** Every setting of `value` (an object read from storage), each broken one at its default. */
function readFields(value: Record<string, unknown>): Appearance {
  const d = DEFAULT_APPEARANCE;
  return {
    theme: typeof value.theme === 'string' && themeNamed(value.theme) ? value.theme : d.theme,
    interfaceSize: typeof value.interfaceSize === 'number' && Number.isFinite(value.interfaceSize) ? clampSize(value.interfaceSize) : d.interfaceSize,
    panelBorders: loose(PANEL_BORDERS, value.panelBorders, d.panelBorders),
    panelBorderColor: readColor(value.panelBorderColor),
    interfaceFont: readFamily('interface', value.interfaceFont),
    codeFont: readFamily('code', value.codeFont),
    terminalFont: readFamily('terminal', value.terminalFont),
    codeFontSize: normalizeFontSize(value.codeFontSize) ?? d.codeFontSize,
    terminalFontSize: normalizeFontSize(value.terminalFontSize) ?? d.terminalFontSize,
    inputStyle: loose(INPUT_STYLES, value.inputStyle, d.inputStyle, true),
    todoStyle: exact(TODO_STYLES, value.todoStyle, d.todoStyle),
    todoCorner: exact(TODO_CORNERS, value.todoCorner, d.todoCorner),
    todoTabProgress: value.todoTabProgress === true,
    todoToasts: value.todoToasts === true,
    hideThinking: value.hideThinking === true,
    typingKisses: typeof value.typingKisses === 'string' && value.typingKisses.toLowerCase() === 'off' ? 'off' : 'auto',
    decorations: typeof value.decorations === 'string' && value.decorations.toLowerCase() === 'hidden' ? 'hidden' : 'shown',
    sceneMotion: exact(SCENE_MOTIONS, value.sceneMotion, d.sceneMotion),
    // Exact ids; a record from before it, or a broken value, is Middle.
    sceneScale: exact(SCENE_SCALES, value.sceneScale, d.sceneScale),
    animateWhileWorking: value.animateWhileWorking !== false,
    transparency: readGlass(value.transparency) ?? d.transparency,
    opacity: readGlass(value.opacity) ?? d.opacity,
    matchAppIcon: value.matchAppIcon !== false,
  };
}

/** A stored record as an object, or null when it is missing or broken. */
function parseRecord(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The stored choice; anything unknown or broken keeps its default. */
export function readAppearance(raw: string | null): Appearance {
  const value = parseRecord(raw);
  return value ? readFields(value) : { ...DEFAULT_APPEARANCE };
}

export async function loadAppearance(storage: KeyValueStorage): Promise<Appearance> {
  try {
    const v2 = parseRecord(await storage.getItem(APPEARANCE_KEY));
    if (v2) return readFields(v2);
    // v1 kept the theme, the size and the borders; the rest starts at the defaults.
    return readAppearance(await storage.getItem(APPEARANCE_V1_KEY));
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

const rounded = (v: number) => Math.round(v * 100) / 100;

export function saveAppearance(storage: KeyValueStorage, appearance: Appearance): Promise<void> {
  return storage.setItem(APPEARANCE_KEY, JSON.stringify({ version: VERSION, ...appearance, transparency: rounded(appearance.transparency), opacity: rounded(appearance.opacity) }));
}

/**
 * What is applied now: the theme's name, whether it is light, its backdrop (null for a theme
 * without one), whether the panels are glass over it, and the whole choice.
 */
export const current: { theme: string; light: boolean; backdrop: Backdrop | null; glass: boolean; appearance: Appearance } = {
  theme: DEFAULT_THEME,
  light: false,
  backdrop: null,
  glass: false,
  appearance: { ...DEFAULT_APPEARANCE },
};

const pick = (a: Appearance): LiveStyle => Object.fromEntries(LIVE_KEYS.map((k) => [k, a[k]])) as LiveStyle;
let live: LiveStyle = pick(DEFAULT_APPEARANCE);
const listeners = new Set<() => void>();

function publish(next: LiveStyle): void {
  const changed = LIVE_KEYS.some((k) => next[k] !== live[k]);
  current.appearance = { ...current.appearance, ...next };
  if (!changed) return;
  live = next;
  for (const listener of [...listeners]) listener();
}

export function liveStyle(): LiveStyle {
  return live;
}

export function subscribeStyle(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The live settings, redrawing when one changes. */
export function useStyle(): LiveStyle {
  return useSyncExternalStore(subscribeStyle, liveStyle, liveStyle);
}

/** Live settings that change nothing in the palette (decorations do: they turn the glass on and off). */
const DRAWN_ONLY: readonly (keyof Appearance)[] = LIVE_KEYS.filter((k) => k !== 'decorations');

/** Change settings with the app open: checked, applied at once and saved with the rest. */
export async function setAppearance(storage: KeyValueStorage, patch: Partial<Appearance>): Promise<void> {
  const next = { ...current.appearance, ...patch };
  const checked = readFields(next as unknown as Record<string, unknown>);
  for (const key of Object.keys(patch) as (keyof Appearance)[]) if (checked[key] !== next[key]) throw new Error(t('native.appearance.not_a_choice', { value: String(next[key]), setting: key }));
  const redraw = (Object.keys(checked) as (keyof Appearance)[]).some((key) => !DRAWN_ONLY.includes(key) && checked[key] !== current.appearance[key]);
  if (redraw) applyAppearance(checked);
  else publish(pick(checked));
  await saveAppearance(storage, { ...current.appearance });
}

/** Change live settings (`setAppearance` for the settings read when drawn). */
export function setStyle(storage: KeyValueStorage, patch: Partial<LiveStyle>): Promise<void> {
  return setAppearance(storage, patch);
}

/** Fill the theme exports in place with `appearance`, and set the live settings. */
export function applyAppearance(appearance: Appearance): void {
  const file = themeNamed(appearance.theme) ?? THEMES[0];
  const roles = parseTheme(file);
  const backdrop = parseBackdrop(file);
  // Glass only where something shows through it: a backdrop with its decorations shown; a solid theme stays opaque.
  const glass = backdrop !== null && appearance.decorations === 'shown' && !roles.solid;
  const derived = derivePalette(roles, glass ? { transparency: appearance.transparency, opacity: appearance.opacity } : null);
  Object.assign(palette, derived);
  Object.assign(colors, buildColors(file, roles, derived, panelEdge(appearance.panelBorders, derived, roles.light, appearance.panelBorderColor)));
  scaleType(appearance.interfaceSize, appearance.codeFontSize, appearance.terminalFontSize);
  type.monoFamily = appearance.codeFont ?? 'monospace';
  type.terminalFamily = appearance.terminalFont ?? type.monoFamily;
  setInterfaceFamily(appearance.interfaceFont);
  current.theme = file.name;
  current.light = roles.light;
  current.backdrop = backdrop;
  current.glass = glass;
  current.appearance = { ...appearance, theme: file.name };
  publish(pick(appearance));
  // The styles made from the exports are made again, and what draws with them redraws.
  themeChanged({ theme: file.name, light: roles.light, glass });
}

/** expo-status-bar's style: dark text over a light theme. */
export function statusBarStyle(): 'light' | 'dark' {
  return current.light ? 'dark' : 'light';
}

let stopIcon: (() => void) | null = null;

/**
 * Read and apply the stored appearance (before the first screen draws, so it starts in it), then
 * keep the app icon on the theme (`appIcon.ts`).
 */
export async function startWithTheme(storage: KeyValueStorage, clock?: Clock): Promise<void> {
  applyAppearance(await loadAppearance(storage));
  if (stopIcon || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
  stopIcon = followThemeIcon({
    platform: Platform.OS,
    native: appIconNative(Platform.OS),
    theme: () => themeNow().theme,
    subscribeTheme,
    enabled: () => liveStyle().matchAppIcon,
    subscribeEnabled: subscribeStyle,
    appState: () => AppState.currentState ?? 'unknown',
    subscribeAppState: (listener) => {
      const sub = AppState.addEventListener('change', listener);
      return () => sub.remove();
    },
    clock,
  });
}
