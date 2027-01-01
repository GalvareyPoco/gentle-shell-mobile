import { AppState } from 'react-native';

import { whileInFront } from '../inFront';

let heard: ((state: string) => void)[];
beforeEach(() => {
  heard = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    heard.push(fn);
    return { remove: () => void (heard = heard.filter((other) => other !== fn)) };
  }) as unknown as typeof AppState.addEventListener);
});
afterEach(() => {
  AppState.currentState = 'active';
  jest.restoreAllMocks();
});

const go = (state: 'active' | 'background') => {
  AppState.currentState = state;
  for (const fn of [...heard]) fn(state);
};

function source() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    tell: () => [...listeners].forEach((l) => l()),
    listeners,
  };
}

it('tells the screen of each change in front; away, only once and on the way back', () => {
  const from = source();
  const seen = jest.fn();
  const stop = whileInFront(from.subscribe)(seen);
  from.tell();
  expect(seen).toHaveBeenCalledTimes(1);
  go('background');
  from.tell();
  from.tell();
  expect(seen).toHaveBeenCalledTimes(1);
  go('active');
  expect(seen).toHaveBeenCalledTimes(2);
  go('background');
  go('active');
  expect(seen).toHaveBeenCalledTimes(2);
  stop();
  expect(from.listeners.size).toBe(0);
  expect(heard).toEqual([]);
});
