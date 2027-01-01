import { loadTinyAsr } from '..';

describe('loadTinyAsr', () => {
  afterEach(() => jest.resetModules());

  it('is null in a build without the native module', () => {
    expect(loadTinyAsr()).toBeNull();
  });

  it('is the native module when the build has it', () => {
    const native = { load: jest.fn() };
    jest.doMock('expo', () => ({ requireOptionalNativeModule: (name: string) => (name === 'GentleTinyasr' ? native : null) }));
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { loadTinyAsr: load } = require('..') as typeof import('..');
      expect(load()).toBe(native);
    });
  });
});
