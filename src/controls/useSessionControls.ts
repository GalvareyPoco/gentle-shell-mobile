import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import type { ConversationSession, ConversationView } from '../conversation/session';
import type { SessionEntry } from '../relay/protocol';
import { SessionControls, type ControlsState } from './controls';

export function useSessionControls(port: ConversationSession, view: ConversationView, entry: Pick<SessionEntry, 'agent' | 'nextModel'> | null): { controls: SessionControls; state: ControlsState } {
  const controls = useMemo(() => new SessionControls(port), [port]);
  const state = useSyncExternalStore(controls.subscribe, controls.snapshot, controls.snapshot);
  const live = view.status === 'live';
  const working = view.transcript.agent.working;
  const was = useRef<{ live: boolean; working: boolean }>({ live: false, working: false });
  useEffect(() => {
    const before = was.current;
    was.current = { live, working };
    if (!live) return;
    if (!before.live) controls.reconnected();
    if (!before.live || (before.working && !working)) void controls.refreshAll();
  }, [controls, live, working]);
  useEffect(() => {
    const off = port.onModelsChanged(() => controls.modelsChanged());
    return () => {
      off();
      controls.stopModels();
    };
  }, [port, controls]);
  const agent = entry?.agent;
  const next = entry?.nextModel;
  const ran = useRef({ agent, next });
  useEffect(() => {
    const before = ran.current;
    ran.current = { agent, next };
    const another = before.agent !== agent;
    if (another) controls.forgetCommands();
    if (live && (another || (before.next !== undefined && next === undefined))) void controls.refreshAgain();
  }, [controls, agent, next, live]);
  return { controls, state };
}
