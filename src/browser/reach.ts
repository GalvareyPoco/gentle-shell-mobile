// An agent's loopback URL means the agent's machine, not the phone: it is loaded from the machine's
// tailnet address only when that answers.

import { hostPort, isLoopbackUrl, withHost } from './url';

/** Whether something answers at `url` (any HTTP answer counts); a probe that throws counts as no. */
export type Probe = (url: string) => Promise<boolean>;

export type Reach =
  | { kind: 'direct'; url: string }
  | { kind: 'machine'; url: string; host: string }
  | { kind: 'unreachable'; reason: 'loopback' | 'machine'; address: string; machine: string; tried: string | null };

export interface PageMachine {
  name: string;
  host: string;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export async function resolvePage(page: { url: string; agent: boolean }, machine: PageMachine | null, probe: Probe): Promise<Reach> {
  if (!page.agent || !isLoopbackUrl(page.url)) return { kind: 'direct', url: page.url };
  const address = hostPort(page.url);
  if (!machine) return { kind: 'unreachable', reason: 'machine', address, machine: '', tried: null };
  if (LOOPBACK.has(machine.host.toLowerCase())) return { kind: 'direct', url: page.url };
  const url = withHost(page.url, machine.host);
  let answers = false;
  try {
    answers = await probe(url);
  } catch {
    answers = false;
  }
  return answers ? { kind: 'machine', url, host: machine.host } : { kind: 'unreachable', reason: 'loopback', address, machine: machine.name, tried: url };
}

export const PROBE_MS = 4000;

/** The app's probe: a plain GET with no credentials; any answer (even an error status) means the port is reachable. */
export const fetchProbe: Probe = async (url) => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROBE_MS);
  try {
    await fetch(url, { method: 'GET', credentials: 'omit', signal: abort.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};
