import { NavigationContext } from '@react-navigation/native';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useOnScreen } from '../onScreen';

it('is off while another screen is over it, or something covers it', async () => {
  const listeners = new Map<string, () => void>();
  const navigation = {
    isFocused: () => true,
    addListener: (event: string, listener: () => void) => {
      listeners.set(event, listener);
      return () => void listeners.delete(event);
    },
  };
  const wrapper = ({ children }: { children: ReactNode }) => <NavigationContext.Provider value={navigation as never}>{children}</NavigationContext.Provider>;
  const { result, rerender, unmount } = await renderHook(({ covered }: { covered: boolean }) => useOnScreen(covered), { initialProps: { covered: false }, wrapper });
  expect(result.current).toBe(true);
  await act(async () => listeners.get('blur')!());
  expect(result.current).toBe(false);
  await act(async () => listeners.get('focus')!());
  expect(result.current).toBe(true);
  await rerender({ covered: true });
  expect(result.current).toBe(false);
  await unmount();
  expect(listeners.size).toBe(0);
});
