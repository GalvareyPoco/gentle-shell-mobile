import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { fakeBack } from '../../testing/shell/testBack';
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
});
