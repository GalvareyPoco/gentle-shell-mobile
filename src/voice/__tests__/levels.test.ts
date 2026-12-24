import { LEVEL_HISTORY, VoiceLevels } from '../levels';

it('keeps the newest levels last, within 0..1 and a fixed length, and tells its listeners', () => {
  const levels = new VoiceLevels();
  const seen = jest.fn();
  const off = levels.subscribe(seen);
  for (const level of [0.2, -1, 7, Number.NaN]) levels.push(level);
  expect(levels.get()).toEqual([0.2, 0, 1]);
  expect(seen).toHaveBeenCalledTimes(3);
  for (let i = 0; i < LEVEL_HISTORY; i++) levels.push(0.5);
  expect(levels.get()).toEqual(Array.from({ length: LEVEL_HISTORY }, () => 0.5));
  off();
  levels.reset();
  expect(levels.get()).toEqual([]);
  expect(seen).toHaveBeenCalledTimes(3 + LEVEL_HISTORY);
});
