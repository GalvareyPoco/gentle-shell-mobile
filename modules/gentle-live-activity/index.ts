// iOS Live Activities (local only, no push tokens); null where the module is not built.

import { loadOptionalNative } from '../optionalNative';

export type LiveState = 'working' | 'needsApproval' | 'needsInput' | 'done' | 'failed';

/** One session's row on the combined card: its title, machine, project and state; nothing of the conversation. */
export interface LiveLine {
  title: string;
  machine: string;
  /** Its project as the live module groups it: its workspace's folder name, else its machine's name. */
  project: string;
  state: LiveState;
}

/** The card's changing part (ActivityKit's ContentState). */
export interface LiveContent {
  state: LiveState;
  detail: string;
  /** The agent's plan: settled tasks of `total` (0 of 0: no plan). */
  done: number;
  total: number;
  /** When it was last told (Unix ms). */
  updatedAt: number;
  title?: string;
  lines?: LiveLine[];
  more?: number;
  /** Where a tap leads: the session needing you; '' opens the app. */
  url?: string;
}

/** The card's words, in the app's language when the card started (the extension can't read the app's). */
export interface LiveLabels {
  working: string;
  needsApproval: string;
  needsInput: string;
  done: string;
  failed: string;
  /** Shown once iOS marks the card stale (no update for a while). */
  stale: string;
  open: string;
  tasks: string;
  /** What VoiceOver reads: `{title}`, `{state}`, `{machine}`. */
  spoken: string;
  spokenTasks: string;
}

/** The card's fixed part (ActivityKit's ActivityAttributes). */
export interface LiveAttributes {
  machine: string;
  sessionTitle: string;
  /** `<machine id>/<session id>`, as the tabs key them. */
  key: string;
  url: string;
  tint: string;
  labels: LiveLabels;
}

export type LiveStatus = 'active' | 'ended' | 'dismissed' | 'stale' | 'pending' | 'unknown';

export interface LiveRecord {
  id: string;
  key: string;
  status: LiveStatus;
  content: LiveContent | null;
}

export interface GentleLiveActivityModule {
  /** iOS 16.2+ and the app declares Live Activities (NSSupportsLiveActivities). */
  isSupported(): boolean;
  /** Start a card; its id. Rejects when the person turned Live Activities off. */
  start(attributes: LiveAttributes, content: LiveContent, staleAfterSeconds: number): Promise<string>;
  update(id: string, content: LiveContent, staleAfterSeconds: number): Promise<void>;
  end(id: string, content: LiveContent | null, dismissAfterSeconds: number): Promise<void>;
  list(): Promise<LiveRecord[]>;
  /** End at once every card whose id isn't in `keep`; how many. */
  endStale(keep: string[]): Promise<number>;
}

export function loadLiveActivityModule(): GentleLiveActivityModule | null {
  return loadOptionalNative<GentleLiveActivityModule>('GentleLiveActivity');
}
