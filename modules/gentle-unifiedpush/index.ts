import { loadOptionalNative } from '../optionalNative';

export interface PushDistributor {
  id: string;
  label: string;
  stopped?: boolean;
}

export interface PushNativeState {
  distributor: string | null;
  endpoint: string | null;
  keys: { p256dh: string; auth: string } | null;
}

export interface PushLook {
  color: string;
  accent: string;
  channel: string;
  channelDescription: string;
  scheme: string;
}

export interface PushSubscriptionRemove {
  remove(): void;
}

export interface GentleUnifiedPushModule {
  distributors(): Promise<PushDistributor[]>;
  state(): Promise<PushNativeState>;
  register(distributor: string, via: string): Promise<void>;
  unregister(): Promise<void>;
  setLook(color: string, accent: string, channel: string, channelDescription: string, scheme: string): Promise<void>;
  wasShown(key: string): boolean;
  markShown(key: string): void;
  addListener(event: 'onEndpoint', listener: (event: { endpoint: string }) => void): PushSubscriptionRemove;
  addListener(event: 'onUnregistered' | 'onFailed', listener: (event: Record<string, never>) => void): PushSubscriptionRemove;
}

export function loadUnifiedPushModule(): GentleUnifiedPushModule | null {
  return loadOptionalNative<GentleUnifiedPushModule>('GentleUnifiedPush');
}

export interface LiveNotice {
  key: string;
  machineId: string;
  sessionId: string;
  aliases: string[];
  title: string;
  text: string;
  state: 'working' | 'needs' | 'done' | 'failed';
  chip: string;
  ongoing: boolean;
  at: number;
  since: number;
  keepMs: number;
  done: number;
  total: number;
  question: string;
  ask: '' | 'confirm' | 'choice' | 'text';
  actions: ('open' | 'approve' | 'deny' | 'answer' | 'reply')[];
  links: string[];
  line: string;
  project: string;
  projectName: string;
  machineName: string;
}

export interface LiveStored {
  key: string;
  machineId: string;
  via: string | null;
  hub: string | null;
  aliases: string[];
  sessionId: string;
  state: LiveNotice['state'];
}

export interface LiveNativeState {
  enabled: boolean;
  canPromote: boolean;
  promoted: boolean;
  background?: boolean;
}

export interface LiveColors {
  colorNeeds: string;
  colorFailed: string;
  colorWorking: string;
  colorDone: string;
  colorNeedsPill: string;
}

export interface LiveLabels extends LiveColors {
  working: string;
  needs: string;
  done: string;
  failed: string;
  needsLine: string;
  doneLine: string;
  failedLine: string;
  open: string;
  approve: string;
  deny: string;
  answer: string;
  replyHint: string;
  summaryAgents: string;
  summaryNeedsOne: string;
  summaryNeedsMany: string;
  summaryWorking: string;
  summaryFailed: string;
  summaryDoneOne: string;
  summaryDoneMany: string;
  summaryMore: string;
  resting: string;
  channel: string;
  channelDescription: string;
  keepMs: number;
  replyTtlMs: number;
  summaryLines: number;
}

export interface LiveEvents {
  onLivePush: { key: string };
  onLiveHold: { on: boolean; cleared?: boolean };
  onLiveWake: Record<string, never>;
}

export interface GentleLiveModule {
  liveState(): Promise<LiveNativeState>;
  liveSetEnabled(on: boolean): Promise<void>;
  liveSetLabels(labels: LiveLabels): Promise<void>;
  liveUpdate(notice: LiveNotice): Promise<void>;
  liveEnd(key: string, lapsed?: boolean): Promise<void>;
  liveEntries?(): Promise<LiveStored[]>;
  liveSetBackground?(on: boolean): Promise<void>;
  liveHold?(on: boolean): Promise<boolean>;
  liveWake?(ms: number): Promise<void>;
  addListener?<Event extends keyof LiveEvents>(event: Event, listener: (event: LiveEvents[Event]) => void): PushSubscriptionRemove;
  liveTakeReply(questionId: string): Promise<string | null>;
  liveOpenSettings(): Promise<void>;
}

export function loadLiveModule(): GentleLiveModule | null {
  const native = loadOptionalNative<GentleLiveModule>('GentleUnifiedPush');
  return native && typeof native.liveUpdate === 'function' ? native : null;
}

export interface GentleLaunchModule {
  takeLaunchLink(): string | null;
}

export function loadLaunchModule(): GentleLaunchModule | null {
  const native = loadOptionalNative<GentleLaunchModule>('GentleUnifiedPush');
  return native && typeof native.takeLaunchLink === 'function' ? native : null;
}
