// Theme-matched app icons: alternate icons on iOS, launcher activity-aliases on Android.

import { loadOptionalNative } from '../optionalNative';

export interface GentleAppIconModule {
  /**
   * The variant shown now, of `ids`: on iOS the alternate icon's name, null for the primary icon;
   * on Android the enabled alias's variant.
   */
  current(ids: string[]): Promise<string | null>;
  /** Show `id` (null on iOS: the primary icon). */
  setIcon(id: string | null, ids: string[]): Promise<void>;
}

export function loadAppIconModule(): GentleAppIconModule | null {
  return loadOptionalNative<GentleAppIconModule>('GentleAppIcon');
}
