import type * as Expo from 'expo';

export function loadOptionalNative<T>(name: string): T | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require('expo') as typeof Expo;
    return requireOptionalNativeModule<T>(name) ?? null;
  } catch {
    return null;
  }
}
