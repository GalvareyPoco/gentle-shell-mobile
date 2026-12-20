import { t } from '../i18n';
import type { RelayMessage } from './protocol';

export const NTFY_URL_LIMIT = 2048;
export const NTFY_TOKEN_LIMIT = 256;

const graphic = (text: string): boolean => /^[\x21-\x7E]*$/.test(text);

export function isNtfyUrl(url: string): boolean {
  if (!url.startsWith('https://')) return false;
  const rest = url.slice('https://'.length);
  const slash = rest.indexOf('/');
  if (slash < 0) return false;
  const server = rest.slice(0, slash);
  const path = rest.slice(slash + 1).split('?')[0];
  return url.length <= NTFY_URL_LIMIT && server !== '' && !server.includes('@') && path.replace(/^\/+|\/+$/g, '') !== '' && graphic(url) && !url.includes('#');
}

export interface NtfySetting {
  url: string;
  token?: string | null;
}

/** What was wrong with a setting: which field (the token itself is never named). */
export type NtfyRefusal = 'url' | 'token';

export function readNtfySetting(input: { url: string; token?: string | null }): { setting: NtfySetting } | { refused: NtfyRefusal } {
  const url = input.url.trim();
  if (!isNtfyUrl(url)) return { refused: 'url' };
  if (input.token === undefined) return { setting: { url } };
  if (input.token === null || input.token.trim() === '') return { setting: { url, token: null } };
  const token = input.token.trim();
  if (token.length > NTFY_TOKEN_LIMIT || !graphic(token)) return { refused: 'token' };
  return { setting: { url, token } };
}

export interface NotifyStatus {
  ntfy: { url: string; tokenSet: boolean } | null;
  pushPhones: number;
}

export function parseNotifyStatus(message: RelayMessage): NotifyStatus | null {
  const phones = message.pushPhones;
  if (typeof phones !== 'number' || !Number.isInteger(phones) || phones < 0) return null;
  const ntfy = message.ntfy;
  if (ntfy === null || ntfy === undefined) return { ntfy: null, pushPhones: phones };
  if (typeof ntfy !== 'object' || typeof (ntfy as RelayMessage).url !== 'string') return null;
  return { ntfy: { url: (ntfy as RelayMessage).url as string, tokenSet: (ntfy as RelayMessage).tokenSet === true }, pushPhones: phones };
}

export function parseNotifyTested(message: RelayMessage): { channel: 'ntfy' | 'push'; error: string | null } | null {
  const channel = message.channel;
  if (channel !== 'ntfy' && channel !== 'push') return null;
  if (typeof message.ok !== 'boolean') return null;
  return { channel, error: message.ok ? null : typeof message.error === 'string' ? message.error : '' };
}

/** A notify message refused on the phone before anything was sent. Its text never carries the message's values. */
export class NotifyMessageRefused extends Error {
  constructor() {
    super(t('native.notify.refused_message'));
    this.name = 'NotifyMessageRefused';
  }
}

export function notifyRead(): RelayMessage {
  return { type: 'notify' };
}

export function notifySet(setting: NtfySetting | null): RelayMessage {
  if (setting === null) return { type: 'notify', ntfy: null };
  const ntfy: RelayMessage = { url: setting.url };
  if (setting.token !== undefined) ntfy.token = setting.token;
  return { type: 'notify', ntfy };
}

export function notifyTest(): RelayMessage {
  return { type: 'notify_test', channel: 'ntfy' };
}

export function checkNotifyMessage(message: RelayMessage): void {
  const keys = Object.keys(message).sort().join(',');
  if (message.type === 'notify_test') {
    if (keys === 'channel,type' && message.channel === 'ntfy') return;
    throw new NotifyMessageRefused();
  }
  if (message.type !== 'notify') throw new NotifyMessageRefused();
  if (keys === 'type') return;
  if (keys !== 'ntfy,type') throw new NotifyMessageRefused();
  const ntfy = message.ntfy;
  if (ntfy === null) return;
  if (!ntfy || typeof ntfy !== 'object' || Array.isArray(ntfy)) throw new NotifyMessageRefused();
  const fields = ntfy as RelayMessage;
  const names = Object.keys(fields).sort().join(',');
  if (names !== 'url' && names !== 'token,url') throw new NotifyMessageRefused();
  if (typeof fields.url !== 'string' || fields.url !== fields.url.trim()) throw new NotifyMessageRefused();
  if ('token' in fields && fields.token !== null && typeof fields.token !== 'string') throw new NotifyMessageRefused();
  const read = readNtfySetting({ url: fields.url, token: 'token' in fields ? (fields.token as string | null) : undefined });
  if ('refused' in read) throw new NotifyMessageRefused();
}
