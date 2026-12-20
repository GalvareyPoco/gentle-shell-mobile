import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, type KeyDownEvent } from 'react-native';

import { loadKeysModule, type GentleKeysModule, type NativeKeyEvent } from '../../modules/gentle-keys';
import { createFlag } from '../state/handoff';

/** What a key event says (React Native's `KeyEvent`, the W3C fields). */
export interface KeyPress {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/** Whose keys: an iPad's (⌘ chords) or Android's (Ctrl chords). */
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

/** The physical key, lowercase: from `code` when there is one (Shift changes `key`), else from `key`. */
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

/** How long the leader waits for its next key (ms): the iOS module's `leaderWindow`. */
export const LEADER_TIMEOUT = 2000;

/** Turns key events into shortcuts, keeping the leader's state between them. */
export class KeyRouter {
  /** When Ctrl+Space was pressed (null: not leading). */
  private leaderSince: number | null = null;

  constructor(
    private readonly platform: KeyPlatform,
    private readonly now: () => number = Date.now,
  ) {}

  /** Ctrl+Space was pressed less than `LEADER_TIMEOUT` ago: the next key is the leader's. */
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
      // Not the leader's: the key as itself.
    }
    if (key === 'space' && ctrl && !meta && !alt) {
      // Ctrl+Shift+Space: voice dictation, not the leader.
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

/** Key names, the same in every language. */
const CTRL = 'Ctrl';
const SHIFT = 'Shift';

/** A chord as the system writes it (the layout menu's hints): ⌘K on an iPad, Ctrl+K on Android. */
export function shortcutLabel(platform: KeyPlatform, kind: 'palette' | 'newTab' | 'closeTab' | 'terminal' | 'toggleFiles' | 'sessions' | 'settings'): string {
  if (kind === 'terminal') return platform === 'mac' ? '⌃`' : `${CTRL}+\``;
  const key = { palette: 'K', newTab: 'T', closeTab: 'W', toggleFiles: 'B', sessions: 'O', settings: ',' }[kind];
  const shift = kind === 'sessions';
  if (platform === 'mac') return `⌘${shift ? '⇧' : ''}${key}`;
  return `${CTRL}+${shift ? `${SHIFT}+` : ''}${key}`;
}

// Whether a hardware keyboard sent a key yet (this app session; a handoff flag, state/handoff.ts,
// so each test starts without one).
const seen = createFlag();

/** A key event arrived: a hardware keyboard is there. */
export function noteHardwareKey(): void {
  seen.raise();
}

export function hardwareKeyboardSeen(): boolean {
  return seen.isRaised();
}

/** A new app session (tests). */
export function forgetHardwareKeyboard(): void {
  seen.lower();
}

/** Whether a hardware keyboard is known, re-rendering when it becomes so. */
export function useHardwareKeyboard(): boolean {
  return useSyncExternalStore(seen.subscribe, hardwareKeyboardSeen);
}

// The native module's keys: one subscription while anything listens, each key handed to the newest
// listener first (the palette before the shell, as a key event bubbles from the focused palette),
// until one stops it.

type KeyHandler = (e: KeyDownEvent) => void;
interface NativeListener {
  handler: { current: KeyHandler };
  paletteKeys: boolean;
}
const nativeListeners: NativeListener[] = [];
let nativeSubscription: { module: GentleKeysModule; remove(): void } | null = null;
let paletteKeysOn = false;

// The review's plain keys: the review the keys go to (touched last), and whether the module was
// asked to forward its keys.
let reviewOwner: object | null = null;
let reviewKeysOn = false;
let reviewAppState: { remove(): void } | null = null;

/** A native key as React Native's own key event, stoppable as one. */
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

/** Subscribes or unsubscribes, and asks for the palette's keys, as the listeners now need. */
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
  // A build from before the review's keys has no setReviewKeys: nothing to ask.
  const review = reviewOwner !== null && nativeSubscription !== null;
  if (review !== reviewKeysOn && typeof module.setReviewKeys === 'function') {
    reviewKeysOn = review;
    void module.setReviewKeys(review).catch(() => undefined);
  }
}

/** `owner` (a review, touched) becomes where the review's plain keys go. */
export function claimReviewKeys(owner: object): void {
  reviewOwner = owner;
  reviewAppState ??= AppState.addEventListener('change', (state) => {
    if (state !== 'active' && reviewOwner) releaseReviewKeys(reviewOwner);
  });
  syncNativeKeys();
}

/** `owner` lets go of the review's keys (unmounted); nothing when another review holds them. */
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

/**
 * The hardware keys the native module catches, as key events to `handler` while the component is
 * mounted (newest listener first; `stopPropagation` keeps a key from the older ones).
 */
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
