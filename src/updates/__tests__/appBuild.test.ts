import type { InstalledApp } from '../../../modules/gentle-update';
import { readAppBuild, RELEASE_CERTIFICATE } from '../appBuild';

const native = (fields: Partial<InstalledApp> = {}) => ({ installed: () => ({ version: '0.1.5', certificates: [RELEASE_CERTIFICATE], abis: ['arm64-v8a'], ...fields }) });

describe('which build of the app this is', () => {
  it('is a release only when signed with the release key alone', () => {
    expect(RELEASE_CERTIFICATE).toBe('137517fd053e80b1d62390e9e2523e42b6fe2efc5e989cc74cba9f0dc7a0921d');
    expect(readAppBuild(native(), 'android', false)).toEqual({ version: '0.1.5', abis: ['arm64-v8a'], release: true });
    expect(readAppBuild(native({ certificates: ['ab'.repeat(32)] }), 'android', false)).toMatchObject({ release: false });
    expect(readAppBuild(native({ certificates: [RELEASE_CERTIFICATE, 'ab'.repeat(32)] }), 'android', false)).toMatchObject({ release: false });
    expect(readAppBuild(native({ certificates: [] }), 'android', false)).toMatchObject({ release: false });
  });

  it('is none on iOS, in the demo, without the module, or when Android can’t tell', () => {
    expect(readAppBuild(native(), 'android', false)).not.toBeNull();
    expect(readAppBuild(native(), 'ios', false)).toBeNull();
    expect(readAppBuild(native(), 'android', true)).toBeNull();
    expect(readAppBuild(null, 'android', false)).toBeNull();
    const broken = () => {
      throw new Error('no package');
    };
    expect(readAppBuild({ installed: broken }, 'android', false)).toBeNull();
  });
});
