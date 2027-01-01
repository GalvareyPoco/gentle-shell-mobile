import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { fakeBack } from '../../testing/shell/testBack';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { IslandSheet } from '../IslandSheet';

describe('IslandSheet', () => {
  it('closes on Back and stops listening once it is gone', async () => {
    const back = fakeBack();
    try {
      const closed: string[] = [];
      const view = await render(
        <IslandSheet title="Model" onClose={() => closed.push('closed')}>
          <Text>Body</Text>
        </IslandSheet>,
      );
      await act(async () => expect(back.press()).toBe(true));
      expect(closed).toEqual(['closed']);
      await act(async () => view.unmount());
      expect(back.count()).toBe(0);
    } finally {
      back.restore();
    }
  });

  const place = () => StyleSheet.flatten(screen.getByTestId('island-place').props.style) as { bottom: number };
  const frame = () => StyleSheet.flatten(screen.getByTestId('sheet-frame').props.style) as { maxWidth?: number; alignSelf?: string };
  const draw = (bottom: number) =>
    render(
      <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, left: 0, bottom }}>
        <IslandSheet title="Model" onClose={() => undefined}>
          <Text>Body</Text>
        </IslandSheet>
      </SafeAreaInsetsContext.Provider>,
    );

  it('stands over the gesture bar', async () => {
    await draw(24);
    expect(place().bottom).toBe(12 + 24);
  });

  it('is at most 560 wide and centred from 600 on, and as wide as it was on a phone', async () => {
    try {
      await restoreWindow();
      const { unmount } = await draw(0);
      expect(frame().maxWidth).toBeUndefined();
      await unmount();
      await setWindow(1180);
      await draw(0);
      expect(frame()).toMatchObject({ maxWidth: 560, alignSelf: 'center' });
    } finally {
      await restoreWindow();
    }
  });
});
