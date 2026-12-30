import { act, renderHook } from '@testing-library/react-native';

import { useSight } from '../sight';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const VIEWPORT = 600;
const MAP_TOP = 100;

async function sight(content: number) {
  const { result } = await renderHook(() => useSight(false));
  const scrollTo = jest.fn();
  result.current.scroll.scrollViewRef.current = { scrollTo } as never;
  const layout = (at: { y?: number; height?: number }) => ({ nativeEvent: { layout: at } }) as never;
  const holds = (height: number) =>
    act(async () => {
      result.current.scroll.onContentSizeChange(400, height);
      jest.advanceTimersByTime(100);
    });
  await act(async () => {
    result.current.scroll.onLayout(layout({ height: VIEWPORT }));
    result.current.map.onLayout(layout({ y: MAP_TOP }));
  });
  await holds(content);
  const rests = (y: number) => act(async () => result.current.scroll.onMomentumScrollEnd({ nativeEvent: { contentOffset: { y } } } as never));
  const show = (top: number, height: number) => act(async () => result.current.show({ top, height }, 20));
  return { result, scrollTo, holds, rests, show };
}

it('is of the end of what is left when what the page holds shrinks, and of its top when all of it fits', async () => {
  const { result, holds, rests } = await sight(2000);
  await rests(1300);
  const at = (top: number) => ({ top: top - MAP_TOP, bottom: top - MAP_TOP + VIEWPORT });
  expect(result.current.seenAt).toEqual(at(1300));
  await holds(1000);
  expect([result.current.seenAt, result.current.look()]).toEqual([at(400), at(400)]);
  await holds(300);
  expect([result.current.seenAt, result.current.look()]).toEqual([at(0), at(0)]);
});

it('stays where it is when what the page holds shrinks under it', async () => {
  const { result, holds, rests } = await sight(2000);
  await rests(300);
  const before = result.current.seenAt;
  await holds(1000);
  expect(result.current.seenAt).toBe(before);
});

it('goes nowhere to show what is whole in it, and goes to what is out of it by any part', async () => {
  const { result, scrollTo, rests, show } = await sight(3000);
  await rests(500);
  const before = result.current.seenAt;
  await show(400, 50);
  await show(950, 50);
  expect(scrollTo).not.toHaveBeenCalled();
  expect(result.current.seenAt).toBe(before);
  await show(951, 50);
  expect(scrollTo.mock.calls).toEqual([[{ y: 1031, animated: true }]]);
  expect(result.current.seenAt).toEqual({ top: 931, bottom: 931 + VIEWPORT });
  await show(0, 50);
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 80, animated: true });
});
