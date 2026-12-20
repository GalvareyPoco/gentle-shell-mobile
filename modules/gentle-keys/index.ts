// Hardware-keyboard shortcuts, caught natively because React Native delivers no key events on iOS
// and only focused-view ones on Android.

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
  /** Catch the palette's plain keys (arrows, ↵, Tab, esc, ⌃N/⌃P) too, or stop. */
  setPaletteKeys(on: boolean): Promise<void>;
  /**
   * Catch the review's plain keys (j k a r c, Shift+A, Shift+R, esc) too, or stop; never while a
   * text field has the focus.
   */
  setReviewKeys?(on: boolean): Promise<void>;
}

export function loadKeysModule(): GentleKeysModule | null {
  return loadOptionalNative<GentleKeysModule>('GentleKeys');
}
