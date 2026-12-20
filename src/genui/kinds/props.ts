import type { AskSubject } from '../ask';
import type { OnEvent } from '../events';
import type { SurfaceKind, SurfaceOf } from '../types';

export interface KindProps<K extends SurfaceKind> {
  surface: SurfaceOf<K>;
  onEvent?: OnEvent;
  full?: boolean;
  onAsk?: (subject: AskSubject) => void;
}
