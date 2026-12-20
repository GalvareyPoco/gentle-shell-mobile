// Android's Back (button and swipe) in the shell: one ordered rule, so Back never leaves the app
// while something inside it can close.

import { keyOf, type TabsState } from '../state/tabs';

export type BackStep = 'pass' | 'page' | 'overlay' | 'terminal' | 'card' | 'drawer' | 'tab' | 'home' | 'leave';

export interface BackState {
  /** The shell's screen is on top (no stack screen pushed over it). */
  focused: boolean;
  /** The open overlay shows a page it walked to (Settings' page stack): Back goes to the one before. */
  page?: boolean;
  overlay: boolean;
  /** The floating terminal's card shows (a wide window). */
  terminal?: boolean;
  /** The browser card floats over the conversation (not docked). */
  card?: boolean;
  drawer: boolean;
  tab: string | null | undefined;
  /** The new-session form shows (no tab shown): Back goes to the home. */
  form?: boolean;
}

export function backStep(s: BackState): BackStep {
  if (!s.focused) return 'pass';
  if (s.page) return 'page';
  if (s.overlay) return 'overlay';
  if (s.terminal) return 'terminal';
  if (s.card) return 'card';
  if (s.drawer) return 'drawer';
  if (s.tab !== undefined) return 'tab';
  if (s.form) return 'home';
  return 'leave';
}

/** How many shown tabs are remembered. */
export const HISTORY = 20;

/** `shown` (a tab's key, or `null` for the new tab) on top of the history, once. */
export function rememberShown(history: readonly (string | null)[], shown: string | null): (string | null)[] {
  if (history.length && history[history.length - 1] === shown) return history as (string | null)[];
  return [...history, shown].slice(-HISTORY);
}

/**
 * Where Back goes among the tabs: the newest remembered tab other than the shown one that is still
 * open (the new tab always is), with the history cut after it; else the first tab.
 */
export function tabToGoBackTo(history: readonly (string | null)[], state: TabsState): { key: string | null; history: (string | null)[] } | undefined {
  const first = state.tabs[0] ? keyOf(state.tabs[0]) : null;
  if (state.active === first) return undefined;
  const open = (key: string | null) => key === null || state.tabs.some((t) => keyOf(t) === key);
  for (let i = history.length - 1; i >= 0; i--) {
    const key = history[i];
    if (key === state.active || !open(key)) continue;
    return { key, history: history.slice(0, i + 1) };
  }
  return { key: first, history: [first] };
}
