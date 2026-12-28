import { act, renderHook } from '@testing-library/react-native';

import { useLanding } from '../landing';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function setup() {
  const { result } = await renderHook(() => useLanding(false));
  const scrollTo = jest.fn();
  result.current.page.current = { scrollTo } as never;
  return { landing: result.current, scrollTo };
}

it('lands where it was sent although what it shows changes size on the way', async () => {
  const { landing, scrollTo } = await setup();
  await act(async () => landing.goTo(0));
  landing.rests({ nativeEvent: { contentOffset: { y: 640 } } } as never);
  landing.resized();
  expect(scrollTo.mock.calls).toEqual([[{ y: 0, animated: true }], [{ y: 0, animated: false }]]);
  expect(landing.scrolled.current).toBe(0);
});

it('leaves the page to the finger that takes it', async () => {
  const { landing, scrollTo } = await setup();
  await act(async () => landing.goTo(0));
  landing.taken();
  landing.resized();
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it('does not move later, when something on the page opens or closes', async () => {
  const { landing, scrollTo } = await setup();
  await act(async () => landing.goTo(0));
  jest.advanceTimersByTime(1000);
  landing.resized();
  expect(scrollTo).toHaveBeenCalledTimes(1);
});
