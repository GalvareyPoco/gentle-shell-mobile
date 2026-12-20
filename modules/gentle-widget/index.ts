// Android home-screen widget showing the agents at work.

import { loadOptionalNative } from '../optionalNative';

export interface GentleWidgetModule {
  refresh(): void;
}

export function loadWidgetModule(): GentleWidgetModule | null {
  return loadOptionalNative<GentleWidgetModule>('GentleWidget');
}
