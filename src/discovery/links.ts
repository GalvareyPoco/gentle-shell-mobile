// What a scanned QR code, pasted text or tapped link holds. Pure: it never follows, fetches or
// opens anything.

import { DEFAULT_PORT, parseAddress, type Address } from '../machines/address';

export type MachineLink =
  | { kind: 'tailnet'; host: string; port: number; from: 'address' | 'web' }
  | { kind: 'pairing'; host: string; port: number; code: string; fingerprint: string }
  | { kind: 'unknown'; reason: 'not-a-machine' | 'bad-pairing-link' | 'too-long'; preview: string | null };

/** Longer text is never a machine link (a pairing link is about 150 characters). */
const MAX_LENGTH = 2048;
const PREVIEW_LENGTH = 80;

const PAIRING_PREFIX = 'gentle-shell://pair?';
const PAIRING_VERSION = '1';
const PAIRING_FIELDS = ['v', 'host', 'port', 'code', 'fp'];

const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const UNPRINTABLE_ALL = new RegExp(UNPRINTABLE.source, 'g');

const unknown = (reason: 'not-a-machine' | 'bad-pairing-link' | 'too-long', preview: string | null): MachineLink => ({
  kind: 'unknown',
  reason,
  preview,
});

function preview(text: string): string {
  // Lone surrogates out too, so the excerpt is always well-formed text.
  const printable = text.replace(UNPRINTABLE_ALL, ' ').replace(/[\ud800-\udfff]/g, (c, at: number, all: string) => {
    const code = c.charCodeAt(0);
    if (code < 0xdc00) {
      const next = all.charCodeAt(at + 1);
      return next >= 0xdc00 && next <= 0xdfff ? c : '\ufffd';
    }
    const before = all.charCodeAt(at - 1);
    return before >= 0xd800 && before < 0xdc00 ? c : '\ufffd';
  });
  const chars = Array.from(printable.replace(/\s+/g, ' ').trim());
  return chars.length > PREVIEW_LENGTH ? `${chars.slice(0, PREVIEW_LENGTH).join('')}…` : chars.join('');
}

const PAIRING_HOST = /^[A-Za-z0-9.:-]+$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Rust's `u16::from_str` uses it: an optional `+`, then digits; not 0. */
function pairingPort(text: string): number | null {
  if (!/^\+?\d{1,10}$/.test(text)) return null;
  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * `SHA256:` + 32 bytes in base64url without padding, as the base64 crate's `URL_SAFE_NO_PAD`
 * decodes them.
 */
function validFingerprint(fingerprint: string): boolean {
  if (!fingerprint.startsWith('SHA256:')) return false;
  const digest = fingerprint.slice('SHA256:'.length);
  if (digest.length !== 43 || !BASE64URL.test(digest)) return false;
  return (B64.indexOf(digest[42]) & 0b11) === 0;
}

function parsePairing(link: string): MachineLink | null {
  const query = link.slice(PAIRING_PREFIX.length);
  const fields = new Map<string, string>();
  for (const pair of query.split('&')) {
    const at = pair.indexOf('=');
    if (at < 0) return null;
    const key = pair.slice(0, at);
    if (fields.has(key)) return null;
    fields.set(key, pair.slice(at + 1));
  }
  if (fields.get('v') !== PAIRING_VERSION) return null;
  for (const key of fields.keys()) if (!PAIRING_FIELDS.includes(key)) return null;
  const host = fields.get('host');
  const portText = fields.get('port');
  const code = fields.get('code');
  const fingerprint = fields.get('fp');
  if (host === undefined || !PAIRING_HOST.test(host)) return null;
  const port = portText === undefined ? null : pairingPort(portText);
  if (port === null) return null;
  if (code === undefined || !BASE64URL.test(code)) return null;
  if (fingerprint === undefined || !validFingerprint(fingerprint)) return null;
  return { kind: 'pairing', host, port, code, fingerprint };
}

function magicDnsName(host: string): boolean {
  const labels = host.split('.');
  return labels.length >= 4 && labels[labels.length - 2] === 'ts' && labels[labels.length - 1] === 'net';
}

function tailscaleIpv4(host: string): boolean {
  const octets = host.split('.');
  if (octets.length !== 4 || !octets.every((o) => /^(0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255)) return false;
  const second = Number(octets[1]);
  return octets[0] === '100' && second >= 64 && second <= 127;
}

function webAddress(text: string): Address | null {
  if (!/^https:\/\//i.test(text)) return null;
  const rest = text.slice('https://'.length);
  const end = rest.search(/[/?#\\]/);
  const authority = end < 0 ? rest : rest.slice(0, end);
  if (authority.includes('@') || authority.startsWith('[')) return null;
  // Only the name; the HTTPS port is `tailscale serve`'s, not the server's.
  const name = parseAddress(authority);
  if (name === null || !magicDnsName(name.host)) return null;
  return { host: name.host, port: DEFAULT_PORT };
}

export function parseMachineLink(text: string): MachineLink {
  if (typeof text !== 'string') return unknown('not-a-machine', null);
  if (text.length > MAX_LENGTH) return unknown('too-long', null);
  const trimmed = text.trim();
  if (/^gentle-shell:/i.test(trimmed)) {
    if (!trimmed.startsWith(PAIRING_PREFIX) || UNPRINTABLE.test(trimmed)) return unknown('bad-pairing-link', null);
    return parsePairing(trimmed) ?? unknown('bad-pairing-link', null);
  }
  const shown = preview(trimmed);
  if (trimmed === '' || UNPRINTABLE.test(trimmed) || /[\ud800-\udfff]/.test(trimmed)) {
    return unknown('not-a-machine', shown);
  }

  if (/^(tailscale|ts):\/\//i.test(trimmed)) {
    const address = parseAddress(trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed);
    return address ? { kind: 'tailnet', ...address, from: 'address' } : unknown('not-a-machine', shown);
  }

  const web = webAddress(trimmed);
  if (web) return { kind: 'tailnet', ...web, from: 'web' };

  // A bare name only when it is a MagicDNS name or a Tailscale IPv4 address: any other word is not
  // taken for a host.
  if (/^[A-Za-z0-9.:-]+$/.test(trimmed)) {
    const address = parseAddress(trimmed);
    if (address && (magicDnsName(address.host) || tailscaleIpv4(address.host))) return { kind: 'tailnet', ...address, from: 'address' };
  }
  return unknown('not-a-machine', shown);
}

export const DEEP_LINK_SCHEME = 'gentlemobile';
const DEEP_LINK_PREFIX = `${DEEP_LINK_SCHEME}://add?`;

export function machineFromDeepLink(url: string): MachineLink {
  const refused = unknown('not-a-machine', null);
  if (typeof url !== 'string' || url.length > MAX_LENGTH * 3) return refused;
  if (url.slice(0, DEEP_LINK_PREFIX.length).toLowerCase() !== DEEP_LINK_PREFIX) return refused;
  const query = url.slice(DEEP_LINK_PREFIX.length);
  const [key, ...rest] = query.split('=');
  if (key !== 'address' || rest.length === 0) return refused;
  const encoded = rest.join('=');
  if (encoded === '' || encoded.includes('&')) return refused;
  let address: string;
  try {
    address = decodeURIComponent(encoded);
  } catch {
    return refused;
  }
  const link = parseMachineLink(address);
  return link.kind === 'tailnet' ? link : refused;
}
