import { loadOptionalNative } from '../optionalNative';

describe('loadOptionalNative', () => {
  afterEach(() => jest.resetModules());

  it('returns the registered module', () => {
    const fake = { ping: () => 'pong' };
    jest.doMock('expo', () => ({ requireOptionalNativeModule: (name: string) => (name === 'GentleX' ? fake : null) }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadOptionalNative: load } = require('../optionalNative') as typeof import('../optionalNative');
    expect(load('GentleX')).toBe(fake);
    expect(load('Missing')).toBeNull();
  });

  it('is null when expo cannot be loaded', () => {
    jest.doMock('expo', () => {
      throw new Error('no native runtime');
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadOptionalNative: load } = require('../optionalNative') as typeof import('../optionalNative');
    expect(load('GentleX')).toBeNull();
  });

  it('works for the real call sites without a native runtime', () => {
    expect(loadOptionalNative('GentleNothing')).toBeNull();
  });
});
