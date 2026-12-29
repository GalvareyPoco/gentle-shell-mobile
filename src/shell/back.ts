import { keyOf, type TabsState } from '../state/tabs';

export type BackStep = 'pass' | 'page' | 'overlay' | 'terminal' | 'card' | 'drawer' | 'tab' | 'home' | 'leave';

export interface BackState {
  focused: boolean;
  page?: boolean;
  overlay: boolean;
  terminal?: boolean;
  card?: boolean;
  drawer: boolean;
  tab: string | null | undefined;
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

export const HISTORY = 20;

export function rememberShown(history: readonly (string | null)[], shown: string | null): (string | null)[] {
  if (history.length && history[history.length - 1] === shown) return history as (string | null)[];
  const all = [...history, shown];
  if (all.length <= HISTORY) return all;
  const fromCenter = history[0] === null;
  const last = all.slice(fromCenter ? 1 - HISTORY : -HISTORY);
  const kept = last[0] === null ? last.slice(1) : last;
  return fromCenter ? [null, ...kept] : kept;
}

export function tabToGoBackTo(history: readonly (string | null)[], state: TabsState): { key: string | null; history: (string | null)[] } | undefined {
  const first = state.tabs[0] ? keyOf(state.tabs[0]) : null;
  const fromCenter = history[0] === null;
  if (state.active === first && !fromCenter) return undefined;
  if (state.active === null && history.every((key) => key === null)) return undefined;
  const open = (key: string | null) => key === null || state.tabs.some((t) => keyOf(t) === key);
  for (let i = history.length - 1; i >= 0; i--) {
    const key = history[i];
    if (key === state.active || !open(key)) continue;
    return { key, history: history.slice(0, i + 1) };
  }
  const root = fromCenter ? null : first;
  return state.active === root ? undefined : { key: root, history: [root] };
}
