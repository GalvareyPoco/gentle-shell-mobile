import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, type KeyDownEvent } from 'react-native';

import { loadKeysModule, type GentleKeysModule, type NativeKeyEvent } from '../../modules/gentle-keys';
import { createFlag } from '../state/handoff';

export interface KeyPress {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export type KeyPlatform = 'mac' | 'other';

export type Shortcut =
  | { kind: 'palette' }
  | { kind: 'workspaces' }
  | { kind: 'newTab' }
  | { kind: 'closeTab' }
  | { kind: 'nextTab' }
  | { kind: 'prevTab' }
  | { kind: 'tab'; n: number }
  | { kind: 'lastTab' }
  | { kind: 'toggleFiles' }
  | { kind: 'toggleCompact' }
  | { kind: 'terminal' }
  | { kind: 'sessions' }
  | { kind: 'settings' }
  | { kind: 'agents' }
  | { kind: 'dictate' }
  | { kind: 'escape' };

const MODIFIERS = new Set(['shift', 'control', 'meta', 'alt', 'altgraph', 'capslock', 'os', 'fn']);

export function baseKey(e: KeyPress): string {
  const code = e.code ?? '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  const named: Record<string, string> = {
    Comma: ',',
    Backquote: '`',
    Semicolon: ';',
    Tab: 'tab',
    Escape: 'escape',
    Space: 'space',
    Enter: 'enter',
    ArrowUp: 'arrowup',
    ArrowDown: 'arrowdown',
    ArrowLeft: 'arrowleft',
    ArrowRight: 'arrowright',
  };
  if (named[code]) return named[code];
  if (e.key === ' ') return 'space';
  if (e.key === 'Esc') return 'escape';
  return e.key.toLowerCase();
}

const COMMAND: readonly { key: string; shift: boolean; shortcut: Shortcut }[] = [
  { key: 'k', shift: false, shortcut: { kind: 'palette' } },
  { key: 't', shift: false, shortcut: { kind: 'newTab' } },
  { key: 'n', shift: false, shortcut: { kind: 'newTab' } },
  { key: 'w', shift: false, shortcut: { kind: 'closeTab' } },
  { key: 'w', shift: true, shortcut: { kind: 'closeTab' } },
  { key: 'b', shift: false, shortcut: { kind: 'toggleFiles' } },
  { key: 'o', shift: true, shortcut: { kind: 'sessions' } },
  { key: ',', shift: false, shortcut: { kind: 'settings' } },
  { key: 'a', shift: true, shortcut: { kind: 'agents' } },
];

function leaderEntry(key: string, shift: boolean, raw: string): Shortcut | null {
  if (raw === ':' || (key === ';' && shift)) return { kind: 'palette' };
  if (shift) {
    if (key === 'b') return { kind: 'toggleCompact' };
    if (key === 'w') return { kind: 'workspaces' };
    return null;
  }
  if (/^[1-8]$/.test(key)) return { kind: 'tab', n: Number(key) };
  switch (key) {
    case '9':
      return { kind: 'lastTab' };
    case 'b':
      return { kind: 'toggleFiles' };
    case 'n':
      return { kind: 'nextTab' };
    case 'p':
      return { kind: 'prevTab' };
    case 'c':
      return { kind: 'newTab' };
    case 'x':
      return { kind: 'closeTab' };
    default:
      return null;
  }
}

export const LEADER_TIMEOUT = 2000;

export class KeyRouter {
  private leaderSince: number | null = null;

  constructor(
    private readonly platform: KeyPlatform,
    private readonly now: () => number = Date.now,
  ) {}

  get leading(): boolean {
    return this.leaderSince !== null && this.now() - this.leaderSince < LEADER_TIMEOUT;
  }

  press(e: KeyPress): Shortcut | null {
    const key = baseKey(e);
    if (MODIFIERS.has(key)) return null;
    const ctrl = !!e.ctrlKey;
    const meta = !!e.metaKey;
    const alt = !!e.altKey;
    const shift = !!e.shiftKey;
    if (this.leaderSince !== null) {
      const leading = this.leading;
      this.leaderSince = null;
      if (leading) {
        const entry = ctrl || meta || alt ? null : leaderEntry(key, shift, e.key);
        if (entry) return entry;
        if (key === 'escape') return null;
      }
    }
    if (key === 'space' && ctrl && !meta && !alt) {
      if (shift) return { kind: 'dictate' };
      this.leaderSince = this.now();
      return null;
    }
    if (key === 'escape' && !ctrl && !meta && !alt && !shift) return { kind: 'escape' };
    if (ctrl && !meta && !alt) {
      if (key === 'tab') return { kind: shift ? 'prevTab' : 'nextTab' };
      if (key === '`' && !shift) return { kind: 'terminal' };
    }
    const switcher = this.platform === 'mac' ? ctrl && meta && !alt : ctrl && alt && !meta;
    if (switcher && key === 'k' && !shift) return { kind: 'workspaces' };
    const command = this.platform === 'mac' ? meta && !ctrl && !alt : ctrl && !meta && !alt;
    if (!command) return null;
    if (!shift && /^[1-8]$/.test(key)) return { kind: 'tab', n: Number(key) };
    if (!shift && key === '9') return { kind: 'lastTab' };
    return COMMAND.find((c) => c.key === key && c.shift === shift)?.shortcut ?? null;
  }
}

const CTRL = 'Ctrl';
const SHIFT = 'Shift';

export function shortcutLabel(platform: KeyPlatform, kind: 'palette' | 'newTab' | 'closeTab' | 'terminal' | 'toggleFiles' | 'sessions' | 'settings'): string {
  if (kind === 'terminal') return platform === 'mac' ? '⌃`' : `${CTRL}+\``;
  const key = { palette: 'K', newTab: 'T', closeTab: 'W', toggleFiles: 'B', sessions: 'O', settings: ',' }[kind];
  const shift = kind === 'sessions';
  if (platform === 'mac') return `⌘${shift ? '⇧' : ''}${key}`;
  return `${CTRL}+${shift ? `${SHIFT}+` : ''}${key}`;
}

const seen = createFlag();

export function noteHardwareKey(): void {
  seen.raise();
}

export function hardwareKeyboardSeen(): boolean {
  return seen.isRaised();
}

export function forgetHardwareKeyboard(): void {
  seen.lower();
}

export function useHardwareKeyboard(): boolean {
  return useSyncExternalStore(seen.subscribe, hardwareKeyboardSeen);
}

type KeyHandler = (e: KeyDownEvent) => void;
interface NativeListener {
  handler: { current: KeyHandler };
  paletteKeys: boolean;
}
const nativeListeners: NativeListener[] = [];
let nativeSubscription: { module: GentleKeysModule; remove(): void } | null = null;
let paletteKeysOn = false;

let reviewOwner: object | null = null;
let reviewKeysOn = false;
let reviewAppState: { remove(): void } | null = null;

function keyDownEvent(e: NativeKeyEvent, stopped: { current: boolean }): KeyDownEvent {
  const nativeEvent = { key: e.key, code: e.code, metaKey: e.meta, ctrlKey: e.ctrl, altKey: e.alt, shiftKey: e.shift, repeat: e.repeat };
  return {
    bubbles: true,
    cancelable: true,
    currentTarget: 0,
    defaultPrevented: false,
    dispatchConfig: { registrationName: 'onKeyDown' },
    eventPhase: null,
    preventDefault: () => undefined,
    isDefaultPrevented: () => false,
    stopPropagation: () => {
      stopped.current = true;
    },
    isPropagationStopped: () => stopped.current,
    isTrusted: true,
    nativeEvent,
    persist: () => undefined,
    target: null,
    timeStamp: Date.now(),
    type: 'keyDown',
  } as unknown as KeyDownEvent;
}

function deliverNativeKey(e: NativeKeyEvent): void {
  noteHardwareKey();
  const stopped = { current: false };
  const event = keyDownEvent(e, stopped);
  for (const listener of [...nativeListeners].reverse()) {
    listener.handler.current(event);
    if (stopped.current) return;
  }
}

function syncNativeKeys(): void {
  if (!nativeListeners.length) {
    nativeSubscription?.remove();
    nativeSubscription = null;
  } else if (!nativeSubscription) {
    const module = loadKeysModule();
    if (!module) return;
    const subscription = module.addListener('onKey', deliverNativeKey);
    nativeSubscription = { module, remove: () => subscription.remove() };
  }
  const module = nativeSubscription?.module ?? (paletteKeysOn || reviewKeysOn ? loadKeysModule() : null);
  if (!module) return;
  const palette = nativeListeners.some((l) => l.paletteKeys);
  if (palette !== paletteKeysOn) {
    paletteKeysOn = palette;
    void module.setPaletteKeys(palette).catch(() => undefined);
  }
  const review = reviewOwner !== null && nativeSubscription !== null;
  if (review !== reviewKeysOn && typeof module.setReviewKeys === 'function') {
    reviewKeysOn = review;
    void module.setReviewKeys(review).catch(() => undefined);
  }
}

export function claimReviewKeys(owner: object): void {
  reviewOwner = owner;
  reviewAppState ??= AppState.addEventListener('change', (state) => {
    if (state !== 'active' && reviewOwner) releaseReviewKeys(reviewOwner);
  });
  syncNativeKeys();
}

export function releaseReviewKeys(owner: object): void {
  if (reviewOwner !== owner) return;
  reviewOwner = null;
  reviewAppState?.remove();
  reviewAppState = null;
  syncNativeKeys();
}

export function holdsReviewKeys(owner: object): boolean {
  return reviewOwner === owner;
}

export function useNativeKeys(handler: KeyHandler, options: { paletteKeys?: boolean } = {}): void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  const paletteKeys = !!options.paletteKeys;
  useEffect(() => {
    const listener: NativeListener = { handler: latest, paletteKeys };
    nativeListeners.push(listener);
    syncNativeKeys();
    return () => {
      nativeListeners.splice(nativeListeners.indexOf(listener), 1);
      syncNativeKeys();
    };
  }, [paletteKeys]);
}
