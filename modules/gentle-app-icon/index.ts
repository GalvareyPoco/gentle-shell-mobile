import { loadOptionalNative } from '../optionalNative';

export interface GentleAppIconModule {
  current(ids: string[]): Promise<string | null>;
  setIcon(id: string | null, ids: string[]): Promise<void>;
}

export function loadAppIconModule(): GentleAppIconModule | null {
  return loadOptionalNative<GentleAppIconModule>('GentleAppIcon');
}
