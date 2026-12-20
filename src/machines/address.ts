export const DEFAULT_PORT = 47471;

export interface Address {
  host: string;
  port: number;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const IPV6 = /^[0-9a-f:.]+$/;

function validHost(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  return host.split('.').every((label) => label.length <= 63 && LABEL.test(label));
}

function validPort(text: string): number | null {
  if (!/^\d{1,5}$/.test(text)) return null;
  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * A machine's address as typed: `tailscale://host`, `ts://host`, `host`, or `host:port` (a scheme
 * may carry a port too; an IPv6 address goes in brackets).
 */
export function parseAddress(input: string): Address | null {
  let rest = input.trim().toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//.exec(rest);
  if (scheme) {
    if (scheme[1] !== 'tailscale' && scheme[1] !== 'ts') return null;
    rest = rest.slice(scheme[0].length);
  }
  let host = rest;
  let portText: string | null = null;
  if (rest.startsWith('[')) {
    const end = rest.indexOf(']');
    if (end < 0) return null;
    host = rest.slice(1, end);
    const after = rest.slice(end + 1);
    if (after !== '') {
      if (!after.startsWith(':')) return null;
      portText = after.slice(1);
    }
    if (!host.includes(':') || !IPV6.test(host)) return null;
  } else {
    const colon = rest.lastIndexOf(':');
    if (colon >= 0) {
      host = rest.slice(0, colon);
      portText = rest.slice(colon + 1);
    }
    if (!validHost(host)) return null;
  }
  const port = portText === null ? DEFAULT_PORT : validPort(portText);
  return port === null ? null : { host, port };
}

export function formatAddress({ host, port }: Address): string {
  return `${host.includes(':') ? `[${host}]` : host}:${port}`;
}
