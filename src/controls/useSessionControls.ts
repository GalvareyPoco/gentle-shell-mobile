import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import type { ConversationView } from '../conversation/session';
import { SessionControls, type ControlsPort, type ControlsState } from './controls';

/** The session's controls, read when its snapshot comes and again when a run settles. */
export function useSessionControls(port: ControlsPort, view: ConversationView): { controls: SessionControls; state: ControlsState } {
  const controls = useMemo(() => new SessionControls(port), [port]);
  const state = useSyncExternalStore(controls.subscribe, controls.snapshot, controls.snapshot);
  const live = view.status === 'live';
  const working = view.transcript.agent.working;
  const was = useRef<{ live: boolean; working: boolean }>({ live: false, working: false });
  useEffect(() => {
    const before = was.current;
    was.current = { live, working };
    if (!live) return;
    if (!before.live || (before.working && !working)) void controls.refreshAll();
  }, [controls, live, working]);
  return { controls, state };
}
