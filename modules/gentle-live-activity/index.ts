import { loadOptionalNative } from '../optionalNative';

export type LiveState = 'working' | 'needsApproval' | 'needsInput' | 'done' | 'failed';

export interface LiveLine {
  title: string;
  machine: string;
  project: string;
  state: LiveState;
}

export interface LiveContent {
  state: LiveState;
  detail: string;
  done: number;
  total: number;
  updatedAt: number;
  title?: string;
  lines?: LiveLine[];
  more?: number;
  url?: string;
}

export interface LiveLabels {
  working: string;
  needsApproval: string;
  needsInput: string;
  done: string;
  failed: string;
  stale: string;
  open: string;
  tasks: string;
  spoken: string;
  spokenTasks: string;
}

export interface LiveAttributes {
  machine: string;
  sessionTitle: string;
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
  isSupported(): boolean;
  start(attributes: LiveAttributes, content: LiveContent, staleAfterSeconds: number): Promise<string>;
  update(id: string, content: LiveContent, staleAfterSeconds: number): Promise<void>;
  end(id: string, content: LiveContent | null, dismissAfterSeconds: number): Promise<void>;
  list(): Promise<LiveRecord[]>;
  endStale(keep: string[]): Promise<number>;
}

export function loadLiveActivityModule(): GentleLiveActivityModule | null {
  return loadOptionalNative<GentleLiveActivityModule>('GentleLiveActivity');
}
