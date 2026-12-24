// UnifiedPush on Android: registers a Web Push subscription with a distributor and shows pushes
// while the app is closed.

import { loadOptionalNative } from '../optionalNative';

export interface PushDistributor {
  id: string;
  label: string;
}

export interface PushNativeState {
  distributor: string | null;
  endpoint: string | null;
  /** This phone's Web Push keys, base64url: the P-256 public key (65 bytes, uncompressed) and the auth secret (16 bytes). */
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
  /** Choose `distributor` and register with it, making this phone's keys first when it has none. */
  register(distributor: string, via: string): Promise<void>;
  /** Unregister, forget the endpoint and the keys (a later registration gets new ones). */
  unregister(): Promise<void>;
  /** `color` tints notifications and the live pill, `accent` a live update's progress bar; those showing change at once. */
  setLook(color: string, accent: string, channel: string, channelDescription: string, scheme: string): Promise<void>;
  /** Whether a notification with this key (`<session>|<state>`) was shown lately, by push or locally. */
  wasShown(key: string): boolean;
  markShown(key: string): void;
  addListener(event: 'onEndpoint', listener: (event: { endpoint: string }) => void): PushSubscriptionRemove;
  addListener(event: 'onUnregistered' | 'onFailed', listener: (event: Record<string, never>) => void): PushSubscriptionRemove;
}

export function loadUnifiedPushModule(): GentleUnifiedPushModule | null {
  return loadOptionalNative<GentleUnifiedPushModule>('GentleUnifiedPush');
}

// Live updates: one ongoing notification per active agent session on the "Agent activity" channel,
// updated in place by the running app (these functions) and by the receiver from pushed messages
// with the app closed; on Android 16+ promoted to a Live Update with a status chip.

export interface LiveNotice {
  /** The app's machine id and the session id, `<machine>/<session>`: the one notification it updates. */
  key: string;
  machineId: string;
  sessionId: string;
  /** The names the host's push gives this machine (`this`, `tailscale://host:port`, its fingerprint), so a pushed update finds this notice. */
  aliases: string[];
  title: string;
  text: string;
  state: 'working' | 'needs' | 'done' | 'failed';
  chip: string;
  ongoing: boolean;
  /** When the app computed it (ms): an older update never replaces a newer one. */
  at: number;
  since: number;
  keepMs: number;
  done: number;
  total: number;
  /** The question it waits on (what Approve, Deny or a reply answer); '' when none is known. */
  question: string;
  ask: '' | 'confirm' | 'choice' | 'text';
  /** `reply`: Answer with a reply typed in the notification (free text), offered prefilled in the app, never sent from it. */
  actions: ('open' | 'approve' | 'deny' | 'answer' | 'reply')[];
  links: string[];
  line: string;
  /** Its project, which the combined notification groups by: the workspace (`<machine>:<folder>`), else the machine id (never shown). */
  project: string;
  projectName: string;
  machineName: string;
}

/** An entry the native side keeps, posted by the app or by a push. */
export interface LiveStored {
  key: string;
  /** '' for a pushed one the app hasn't taken over: then `hub`, the host's name for its machine, and `via`, the app's id of the machine subscribed to. */
  machineId: string;
  via: string | null;
  hub: string | null;
  aliases: string[];
  sessionId: string;
  state: LiveNotice['state'];
}

export interface LiveNativeState {
  /** Live updates are on (kept on the phone; on by default). */
  enabled: boolean;
  canPromote: boolean;
  promoted: boolean;
}

export interface LiveLabels {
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
  channel: string;
  channelDescription: string;
  keepMs: number;
  replyTtlMs: number;
  summaryLines: number;
}

export interface GentleLiveModule {
  liveState(): Promise<LiveNativeState>;
  liveSetEnabled(on: boolean): Promise<void>;
  liveSetLabels(labels: LiveLabels): Promise<void>;
  liveUpdate(notice: LiveNotice): Promise<void>;
  liveEnd(key: string): Promise<void>;
  /** Missing in older builds, as is the event. */
  liveEntries?(): Promise<LiveStored[]>;
  /** A push changed the entry `key` while the app runs. */
  addListener?(event: 'onLivePush', listener: (event: { key: string }) => void): PushSubscriptionRemove;
  /**
   * The reply typed in a live update for question `questionId` (its Answer's field, which opened
   * the app), taken once; null when there is none or it was for another question.
   */
  liveTakeReply(questionId: string): Promise<string | null>;
  liveOpenSettings(): Promise<void>;
}

export function loadLiveModule(): GentleLiveModule | null {
  const native = loadOptionalNative<GentleLiveModule>('GentleUnifiedPush');
  // A build of the module from before live updates has none of these.
  return native && typeof native.liveUpdate === 'function' ? native : null;
}
