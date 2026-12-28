import type { GentleUpdateModule } from '../../modules/gentle-update';

export const RELEASE_CERTIFICATE = '137517fd053e80b1d62390e9e2523e42b6fe2efc5e989cc74cba9f0dc7a0921d';

export interface AppBuild {
  version: string;
  abis: readonly string[];
  release: boolean;
}

export function readAppBuild(native: Pick<GentleUpdateModule, 'installed'> | null, os: string, demo: boolean): AppBuild | null {
  if (os !== 'android' || demo || !native) return null;
  try {
    const { version, certificates, abis } = native.installed();
    return { version, abis, release: certificates.length === 1 && certificates[0] === RELEASE_CERTIFICATE };
  } catch {
    return null;
  }
}
