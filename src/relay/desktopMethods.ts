// Kept apart from desktop.ts so the relay client can check every `desktop` message without an
// import cycle.

import { t } from '../i18n';

export const DESKTOP_SCHEMA = 'gentle-shell.desktop-rpc/v1';

/**
 * The reads: they change no configuration on the machine (`refresh_subscription_usage` refetches a
 * cache; `get_update_status` with `refresh: true` looks the versions up once, which the desktop
 * does not count as a pure read; running an update stays the launcher's job).
 */
export const DESKTOP_READS = [
  'get_config',
  'get_permission_mode',
  'get_review_mode',
  'list_subagents',
  'get_subagent_thread',
  'list_jobs',
  'get_job_output',
  'get_changes',
  'get_change_diff',
  'get_subscription_usage',
  'refresh_subscription_usage',
  'get_usage_stats',
  'get_status',
  'list_sessions',
  'get_background_subagents',
  'get_profile_binding',
  'list_agent_definitions',
  'get_auth_status',
  'get_update_status',
] as const;

/** The named writes: each acts on the machine, none replaces a configuration store from the phone's data. */
export const DESKTOP_WRITES = [
  'set_permission_mode',
  'set_review_mode',
  'cancel_subagent',
  'cancel_job',
  'apply_profile',
  'clear_profile_binding',
  'set_background_subagents',
  'switch_session',
] as const;

export type DesktopReadMethod = (typeof DESKTOP_READS)[number];
export type DesktopWriteMethod = (typeof DESKTOP_WRITES)[number];
export type DesktopMethod = DesktopReadMethod | DesktopWriteMethod;

const STORE_WRITE = 'set_config';

export function desktopMethodKind(method: string): 'read' | 'write' | 'store-write' | null {
  if ((DESKTOP_READS as readonly string[]).includes(method)) return 'read';
  if ((DESKTOP_WRITES as readonly string[]).includes(method)) return 'write';
  if (method === STORE_WRITE) return 'store-write';
  return null;
}

export class DesktopMethodRefused extends Error {
  constructor(readonly method: string, why = t('native.guard.not_desktop_method')) {
    super(t('native.guard.refused_method', { method: JSON.stringify(method), why }));
    this.name = 'DesktopMethodRefused';
  }
}

export function checkDesktopMethod(method: string, only: 'any' | 'writes' = 'any'): void {
  const kind = desktopMethodKind(method);
  if (kind === 'store-write') throw new DesktopMethodRefused(method, t('native.guard.store_write_only'));
  if (kind === null) throw new DesktopMethodRefused(method);
  if (only === 'writes' && kind !== 'write') throw new DesktopMethodRefused(method, t('native.guard.not_named_write'));
}

export function desktopPayload(requestId: string, method: DesktopMethod, params: Record<string, unknown> = {}): string {
  checkDesktopMethod(method);
  return JSON.stringify({ schema: DESKTOP_SCHEMA, requestId, method, params });
}

declare const CONFIG_WRITE: unique symbol;

export interface ConfigWriteCapability {
  readonly [CONFIG_WRITE]: true;
}

const capability = Object.freeze({}) as ConfigWriteCapability;
let claimed = false;

/**
 * The store write capability, handed out once (`settings/desktopConfig.ts` claims it when it
 * loads); any later claim throws, sending nothing.
 */
export function claimConfigWrite(): ConfigWriteCapability {
  if (claimed) throw new DesktopMethodRefused(STORE_WRITE, 'its capability is already held by the store write guard');
  claimed = true;
  return capability;
}

/** The `set_config` payloads built with the capability and not sent yet: the only ones `RelayClient.desktop` lets through. */
const sanctioned = new Set<string>();

export function configWritePayload(cap: ConfigWriteCapability, requestId: string, params: Record<string, unknown>): string {
  if (cap !== capability) throw new DesktopMethodRefused(STORE_WRITE, 'only the store write guard can build it');
  const text = JSON.stringify({ schema: DESKTOP_SCHEMA, requestId, method: STORE_WRITE, params });
  sanctioned.add(text);
  return text;
}

export function forgetConfigWritePayload(text: string): void {
  sanctioned.delete(text);
}

export function checkDesktopPayload(payload: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new DesktopMethodRefused('', 'its payload is not JSON');
  }
  const method = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).method : undefined;
  // Only text as this app builds it: no repeated or escaped key another reader could take differently.
  if (JSON.stringify(parsed) !== payload) throw new DesktopMethodRefused(String(method ?? ''), 'its payload is not as this app builds it');
  if (typeof method !== 'string') throw new DesktopMethodRefused(String(method), 'its payload names no method');
  if (method === STORE_WRITE) {
    if (!sanctioned.delete(payload)) throw new DesktopMethodRefused(method, 'only the store write guard can send it');
    return;
  }
  checkDesktopMethod(method);
}
