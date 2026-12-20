import { briefsNow, setBrief, subscribeBriefs } from '../conversation/ui/todoBriefs';

afterEach(() => setBrief('m1/s1', null));

it('reads the briefs and hears each change, until unsubscribed', () => {
  const heard: number[] = [];
  const stop = subscribeBriefs(() => heard.push(briefsNow().size));
  setBrief('m1/s1', { done: 3, total: 9, blocked: 0 });
  expect(briefsNow().get('m1/s1')).toEqual({ done: 3, total: 9, blocked: 0 });
  // The same brief again is no change.
  setBrief('m1/s1', { done: 3, total: 9, blocked: 0 });
  stop();
  setBrief('m1/s1', null);
  expect(heard).toEqual([1]);
  expect(briefsNow().has('m1/s1')).toBe(false);
});
