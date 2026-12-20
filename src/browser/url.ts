export type AddressResult = { ok: true; url: string } | { ok: false; reason: 'scheme'; scheme: string } | { ok: false; reason: 'invalid' };

export type CanvasNotice = { kind: 'open'; url: string; refreshed: boolean } | { kind: 'stopped' };

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** http(s), something after the scheme, no space or control character. */
export function isWebUrl(url: string): boolean {
  const lower = url.slice(0, 8).toLowerCase();
  const rest = lower.startsWith('https://') ? url.slice(8) : lower.startsWith('http://') ? url.slice(7) : null;
  return !!rest && !/\s/.test(url) && !CONTROL.test(url);
}

interface Parts {
  scheme: 'http' | 'https';
  host: string;
  port: string | null;
  rest: string;
  userinfo: boolean;
}

function parts(url: string): Parts | null {
  const m = /^(https?):\/\/([^/?#]*)(.*)$/i.exec(url);
  if (!m) return null;
  const scheme = m[1].toLowerCase() as Parts['scheme'];
  let authority = m[2];
  const userinfo = authority.includes('@');
  if (userinfo) authority = authority.slice(authority.lastIndexOf('@') + 1);
  let host: string;
  let port: string | null = null;
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end < 0) return null;
    host = authority.slice(1, end);
    const after = authority.slice(end + 1);
    if (after) {
      if (!after.startsWith(':')) return null;
      port = after.slice(1);
    }
    if (!/^[0-9a-fA-F:.]+$/.test(host) || !host.includes(':')) return null;
  } else {
    const at = authority.lastIndexOf(':');
    host = at >= 0 ? authority.slice(0, at) : authority;
    port = at >= 0 ? authority.slice(at + 1) : null;
  }
  if (!host) return null;
  if (port !== null && port !== '' && !(/^\d{1,5}$/.test(port) && Number(port) <= 65535)) return null;
  if (!/^[^\s/?#\\%{}$`<>"'|^]+$/.test(host)) return null;
  return { scheme, host, port: port === '' ? null : port, rest: m[3], userinfo };
}

function loadable(url: string): boolean {
  return isWebUrl(url) && parts(url) !== null;
}

/**
 * http(s) URLs as typed (the scheme lowercased), a bare host gets https://, or http:// for local
 * servers (localhost, *.localhost, IP addresses).
 */
export function typedAddress(text: string): AddressResult {
  const typed = text.trim();
  const lower = typed.toLowerCase();
  for (const scheme of ['https://', 'http://']) {
    if (lower.startsWith(scheme)) {
      const url = `${scheme}${typed.slice(scheme.length)}`;
      return loadable(url) ? { ok: true, url } : { ok: false, reason: 'invalid' };
    }
  }
  // A scheme of its own (`file:`, `content:`, `javascript:`), not a host and port (`localhost:3000`).
  const scheme = /^([a-z][a-z0-9+-]*):(.*)$/i.exec(typed);
  if (scheme && /^[/a-z]/i.test(scheme[2])) return { ok: false, reason: 'scheme', scheme: scheme[1].toLowerCase() };
  const authority = typed.split(/[/?#]/)[0] ?? '';
  let host: string;
  let port: string | null;
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end < 0) return { ok: false, reason: 'invalid' };
    const ip = authority.slice(1, end);
    if (!/^[0-9a-fA-F:.]+$/.test(ip) || !ip.includes(':')) return { ok: false, reason: 'invalid' };
    const after = authority.slice(end + 1);
    if (after && !after.startsWith(':')) return { ok: false, reason: 'invalid' };
    host = authority;
    port = after ? after.slice(1) : null;
  } else {
    const at = authority.indexOf(':');
    host = at >= 0 ? authority.slice(0, at) : authority;
    port = at >= 0 ? authority.slice(at + 1) : null;
  }
  if (port !== null && !(/^\d+$/.test(port) && Number(port) <= 65535)) return { ok: false, reason: 'invalid' };
  const name = host.toLowerCase();
  const local = name === 'localhost' || name.endsWith('.localhost') || name.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(name);
  const named = name.includes('.') && !name.startsWith('-') && !name.startsWith('.') && /^[a-z0-9.-]+$/.test(name);
  if (!local && !named) return { ok: false, reason: 'invalid' };
  const url = `${local ? 'http://' : 'https://'}${typed}`;
  return loadable(url) ? { ok: true, url } : { ok: false, reason: 'invalid' };
}

export function httpUrl(text: string): string | null {
  const lower = text.toLowerCase();
  const found = ['http://', 'https://']
    .map((scheme) => [lower.indexOf(scheme), scheme] as const)
    .filter(([at]) => at >= 0)
    .sort((a, b) => a[0] - b[0])[0];
  if (!found) return null;
  const [at, scheme] = found;
  const rest = text.slice(at);
  let end = rest.length;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (/\s/.test(c) || CONTROL.test(c) || `"'\`<>(){},;`.includes(c)) {
      end = i;
      break;
    }
  }
  let url = rest.slice(0, end).replace(/[.,:;!?]+$/, '');
  // A log may wrap the URL in brackets, but an IPv6 host keeps its own.
  if (url.endsWith(']')) {
    const authority = url.slice(scheme.length);
    if (!authority.startsWith('[') || authority.split(']').length - 1 > 1) url = url.slice(0, -1);
  }
  const authority = url.slice(scheme.length);
  const host = authority.split(/[/?#]/)[0] ?? '';
  if (!host || host.includes('@')) return null;
  return url;
}

export function loopbackUrl(text: string): string | null {
  const url = httpUrl(text);
  if (!url) return null;
  const p = parts(url);
  if (!p || p.userinfo || !LOOPBACK_HOSTS.has(p.host.toLowerCase())) return null;
  return loadable(url) ? url : null;
}

export function isLoopbackUrl(url: string): boolean {
  const p = parts(url);
  return !!p && !p.userinfo && LOOPBACK_HOSTS.has(p.host.toLowerCase());
}

export function withHost(url: string, host: string): string {
  const p = parts(url);
  if (!p) return url;
  const shown = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `${p.scheme}://${shown}${p.port ? `:${p.port}` : ''}${p.rest}`;
}

export function hostPort(url: string): string {
  const p = parts(url);
  if (!p) return url;
  const host = p.host.includes(':') ? `[${p.host}]` : p.host;
  return p.port ? `${host}:${p.port}` : host;
}

/** The same scheme, host and port (any case) and the same rest, a trailing `/` aside. */
export function samePage(a: string, b: string): boolean {
  const key = (url: string) => {
    const trimmed = url.trim().replace(/\/+$/, '');
    const at = trimmed.indexOf('://');
    const scheme = at >= 0 ? trimmed.slice(0, at) : '';
    const rest = at >= 0 ? trimmed.slice(at + 3) : trimmed;
    const cut = rest.search(/[/?#]/);
    const host = cut >= 0 ? rest.slice(0, cut) : rest;
    const tail = cut >= 0 ? rest.slice(cut) : '';
    return `${scheme.toLowerCase()}://${host.toLowerCase()}${tail}`;
  };
  return key(a) === key(b);
}

export function hostLabel(url: string): string {
  const at = url.indexOf('://');
  const rest = at >= 0 ? url.slice(at + 3) : url;
  const host = rest.split(/[/?#]/)[0];
  return host || url;
}

export function designSlug(url: string): string | null {
  const at = url.indexOf('/d/');
  if (at < 0) return null;
  const slug = url.slice(at + 3).split('/')[0];
  return slug || null;
}

export function shownAddress(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}

export function isCanvasUrl(url: string): boolean {
  return loadable(url) && isLoopbackUrl(url);
}

function canvasUrl(url: string): boolean {
  return ['http://127.0.0.1:', 'http://localhost:'].some((prefix) => url.startsWith(prefix) && url.length > prefix.length) && isCanvasUrl(url);
}

/**
 * "Design canvas: <url>", "Design canvas refreshed: <url>" or "Design canvas stopped." in a notify
 * message or a gentle_design result text.
 */
export function canvasNotice(text: string): CanvasNotice | null {
  if (text.trimStart().startsWith('Design canvas stopped.')) return { kind: 'stopped' };
  for (const [prefix, refreshed] of [
    ['Design canvas refreshed: ', true],
    ['Design canvas: ', false],
  ] as const) {
    const at = text.indexOf(prefix);
    if (at < 0) continue;
    const url = text.slice(at + prefix.length).split(/\s+/)[0] ?? '';
    if (canvasUrl(url)) return { kind: 'open', url, refreshed };
  }
  return null;
}
