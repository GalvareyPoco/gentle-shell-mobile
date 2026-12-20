import type { Change } from '../transitions';

export { tapOfPushLink } from '../live/link';

const HOST = /^[a-z0-9](?:[a-z0-9-]{0,62})(?:\.[a-z0-9-]{1,63})*\.?$/;

export function phoneWebAddress(text: string): string | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  const match = /^https:\/\/([^/?#\\]*)/i.exec(trimmed);
  if (!match) return null;
  const authority = match[1].toLowerCase();
  if (authority === '' || authority.includes('@') || authority.startsWith('[')) return null;
  const colon = authority.lastIndexOf(':');
  let host = authority;
  let port = '';
  if (colon >= 0) {
    host = authority.slice(0, colon);
    const text = authority.slice(colon + 1);
    if (!/^\d{1,5}$/.test(text) || Number(text) < 1 || Number(text) > 65535) return null;
    port = `:${Number(text)}`;
  }
  if (!HOST.test(host)) return null;
  return `https://${host.replace(/\.$/, '')}${port}/`;
}

export function defaultWebAddress(machine: { host: string }): string | null {
  const host = machine.host.trim().toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  if (labels.length < 4 || labels[labels.length - 2] !== 'ts' || labels[labels.length - 1] !== 'net') return null;
  return phoneWebAddress(`https://${host}/`);
}

export function changeState(change: Change): 'waiting' | 'error' | 'idle' {
  return change === 'needs-you' ? 'waiting' : change === 'failed' ? 'error' : 'idle';
}

export function dedupeKey(sessionId: string, state: string): string {
  return `${sessionId}|${state}`;
}
