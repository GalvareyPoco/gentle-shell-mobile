import { loadOptionalNative } from '../optionalNative';

export interface GentleWidgetModule {
  refresh(): void;
}

export function loadWidgetModule(): GentleWidgetModule | null {
  return loadOptionalNative<GentleWidgetModule>('GentleWidget');
}
