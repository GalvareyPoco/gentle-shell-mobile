import { readSceneMessage, SCENE_ERROR_LIMIT, SCENE_MESSAGE_LIMIT } from '../messages';

const read = (m: unknown) => readSceneMessage(JSON.stringify(m));

describe('readSceneMessage: the only messages the scene page may send', () => {
  it('accepts ready, stats and error with exactly their fields', () => {
    expect(read({ type: 'ready', scene: 'koi-pond' })).toEqual({ type: 'ready', scene: 'koi-pond' });
    expect(read({ type: 'stats', frames: 12, average: 3.5, worst: 9.25, totalAverage: 43.5, totalWorst: 49.25, interval: 50 })).toEqual({ type: 'stats', frames: 12, average: 3.5, worst: 9.25, totalAverage: 43.5, totalWorst: 49.25, interval: 50 });
    expect(read({ type: 'error', message: 'Error: broken' })).toEqual({ type: 'error', message: 'Error: broken' });
  });

  it('ignores every other type, including the terminal page’s', () => {
    for (const type of ['input', 'link', 'size', 'modes', 'open', 'navigate', 'send', 'READY', '']) expect(read({ type, data: 'x', url: 'https://example.com' })).toBeNull();
    expect(read({ scene: 'koi-pond' })).toBeNull();
  });

  it('ignores a known type with extra or missing fields', () => {
    expect(read({ type: 'ready', scene: 'koi-pond', url: 'https://example.com' })).toBeNull();
    expect(read({ type: 'ready' })).toBeNull();
    expect(read({ type: 'stats', frames: 1, average: 1, worst: 1 })).toBeNull();
    // The scene's frame alone, without the totals with painting, is not a stats message any more.
    expect(read({ type: 'stats', frames: 1, average: 1, worst: 1, interval: 50 })).toBeNull();
    expect(read({ type: 'stats', frames: 1, average: 1, worst: 1, totalAverage: 2, interval: 50 })).toBeNull();
    expect(read({ type: 'stats', frames: 1, average: 1, worst: 1, totalAverage: 2, totalWorst: 2, interval: 50, extra: 1 })).toBeNull();
    expect(read({ type: 'error', message: 'x', stack: 'y' })).toBeNull();
  });

  it('ignores values out of bounds', () => {
    expect(read({ type: 'ready', scene: '../etc' })).toBeNull();
    expect(read({ type: 'ready', scene: 'a'.repeat(65) })).toBeNull();
    const ok = { type: 'stats', frames: 1, average: 1, worst: 1, totalAverage: 2, totalWorst: 2, interval: 50 };
    expect(read(ok)).not.toBeNull();
    expect(read({ ...ok, frames: 0 })).toBeNull();
    expect(read({ ...ok, frames: 1.5 })).toBeNull();
    expect(read({ ...ok, average: -1 })).toBeNull();
    expect(read({ ...ok, worst: 1e9 })).toBeNull();
    expect(read({ ...ok, average: '1' })).toBeNull();
    expect(read({ ...ok, totalAverage: -1 })).toBeNull();
    expect(read({ ...ok, totalAverage: '2' })).toBeNull();
    expect(read({ ...ok, totalWorst: 1e9 })).toBeNull();
    expect(read({ ...ok, totalWorst: 60_001 })).toBeNull();
    expect(read({ ...ok, totalWorst: 60_000 })).not.toBeNull();
    expect(read({ ...ok, totalWorst: null })).toBeNull();
    expect(readSceneMessage('{"type":"stats","frames":1,"average":1,"worst":1,"totalAverage":2,"totalWorst":2,"interval":1e999}')).toBeNull();
    expect(readSceneMessage('{"type":"stats","frames":1,"average":1,"worst":1,"totalAverage":1e999,"totalWorst":2,"interval":50}')).toBeNull();
    expect(read({ type: 'error', message: 'x'.repeat(SCENE_ERROR_LIMIT + 1) })).toBeNull();
    expect(read({ type: 'error', message: 42 })).toBeNull();
  });

  it('ignores what is not a JSON object, or is too long to read', () => {
    for (const data of ['', 'ready', '[]', 'null', '42', '"ready"', '{']) expect(readSceneMessage(data)).toBeNull();
    expect(readSceneMessage(undefined)).toBeNull();
    expect(readSceneMessage(JSON.stringify({ type: 'error', message: 'x' }).padEnd(SCENE_MESSAGE_LIMIT + 1, ' '))).toBeNull();
  });

  it('does not let a payload set the prototype', () => {
    const m = readSceneMessage('{"type":"ready","scene":"aurora","__proto__":{"polluted":true}}');
    expect(m).toBeNull();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
