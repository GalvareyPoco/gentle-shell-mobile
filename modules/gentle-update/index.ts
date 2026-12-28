import { loadOptionalNative } from '../optionalNative';

export interface InstalledApp {
  version: string;
  certificates: string[];
  abis: string[];
}

export interface GentleUpdateModule {
  installed(): InstalledApp;
}

export function loadUpdateModule(): GentleUpdateModule | null {
  return loadOptionalNative<GentleUpdateModule>('GentleUpdate');
}
