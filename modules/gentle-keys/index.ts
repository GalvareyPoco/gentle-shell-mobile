import { loadOptionalNative } from '../optionalNative';

export interface NativeKeyEvent {
  key: string;
  code: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  repeat: boolean;
}

export interface GentleKeysModule {
  addListener(event: 'onKey', listener: (event: NativeKeyEvent) => void): { remove(): void };
  setPaletteKeys(on: boolean): Promise<void>;
  setReviewKeys?(on: boolean): Promise<void>;
}

export function loadKeysModule(): GentleKeysModule | null {
  return loadOptionalNative<GentleKeysModule>('GentleKeys');
}
