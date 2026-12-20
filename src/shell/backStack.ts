import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import type { TabsState } from '../state/tabs';
import { backStep, rememberShown, tabToGoBackTo } from './back';

/** What shows, as the rule reads it (back.ts `BackState`). */
export interface BackInput {
  /** Whether the shell is on top (no stack screen pushed over it); true when not given. */
  isFocused?: () => boolean;
  tabs: TabsState;
  /** The open overlay shows a page it walked to (Settings' page stack). */
  page: boolean;
  overlay: boolean;
  /** The floating terminal's card shows. */
  terminal: boolean;
  /** The browser card floats over the conversation. */
  card: boolean;
  drawer: boolean;
  /** The new-session form shows, no tab shown. */
  form?: boolean;
}

export interface BackActions {
  /** A page back in the open overlay. */
  page(): void;
  overlay(): void;
  terminal(): void;
  /** The floating browser card hidden. */
  card(): void;
  drawer(): void;
  /** The tab Back goes to shown (`null` the new tab). */
  activate(key: string | null): void;
  /** The home again, from the new-session form. */
  home(): void;
}

export function useShellBack(input: BackInput, actions: BackActions): () => boolean {
  // The tabs shown, newest last.
  const history = useRef<(string | null)[]>([]);
  useEffect(() => {
    history.current = rememberShown(history.current, input.tabs.active);
  }, [input.tabs.active]);

  const now = useRef({ input, actions });
  useEffect(() => {
    now.current = { input, actions };
  });

  const press = useCallback((): boolean => {
    const { input: s, actions: run } = now.current;
    const target = tabToGoBackTo(history.current, s.tabs);
    const step = backStep({ focused: s.isFocused?.() ?? true, page: s.page, overlay: s.overlay, terminal: s.terminal, card: s.card, drawer: s.drawer, tab: target?.key, form: s.form });
    switch (step) {
      case 'page':
        run.page();
        return true;
      case 'overlay':
        run.overlay();
        return true;
      case 'terminal':
        run.terminal();
        return true;
      case 'card':
        run.card();
        return true;
      case 'drawer':
        run.drawer();
        return true;
      case 'tab':
        history.current = target!.history;
        run.activate(target!.key);
        return true;
      case 'home':
        run.home();
        return true;
      default:
        return false;
    }
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', press);
    return () => sub.remove();
  }, [press]);
  return press;
}
