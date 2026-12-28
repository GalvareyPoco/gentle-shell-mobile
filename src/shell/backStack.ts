import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import type { TabsState } from '../state/tabs';
import { backStep, rememberShown, tabToGoBackTo } from './back';

export interface BackInput {
  isFocused?: () => boolean;
  tabs: TabsState;
  page: boolean;
  overlay: boolean;
  terminal: boolean;
  card: boolean;
  drawer: boolean;
  form?: boolean;
}

export interface BackActions {
  page(): void;
  overlay(): void;
  terminal(): void;
  card(): void;
  drawer(): void;
  activate(key: string | null): void;
  home(): void;
}

export function useShellBack(input: BackInput, actions: BackActions): () => boolean {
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
