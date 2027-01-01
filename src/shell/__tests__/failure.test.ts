import { failureReason } from '../sidebar';

describe('failureReason', () => {
  it.each([
    [{ state: 'error', error: 'npm test failed' }, 'npm test failed'],
    [{ state: 'error' }, ''],
    [{ state: 'idle', failed: '529 overloaded' }, '529 overloaded'],
    [{ state: 'working', failed: '529 overloaded' }, undefined],
    [{ state: 'waiting', failed: '529 overloaded' }, undefined],
    [{ state: 'idle' }, undefined],
  ])('%j says %j', (entry, why) => {
    expect(failureReason(entry as Parameters<typeof failureReason>[0])).toBe(why);
  });
});
