import { getTransport, isDemoTransport, type NativeRelayModule } from '../index';

const native = {} as NativeRelayModule;

describe('which relay the app runs on', () => {
  it('a demo build runs on the demo relay even with the native module', () => {
    expect(isDemoTransport(getTransport(native, true))).toBe(true);
  });

  it('a normal build uses the native module when it is linked', () => {
    expect(isDemoTransport(getTransport(native, false))).toBe(false);
  });
});
