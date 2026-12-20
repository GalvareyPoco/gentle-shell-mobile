import { t } from '../i18n';
import { DEFAULT_PORT, parseAddress, type Address } from './address';

export interface ImportEntry extends Address {
  name: string;
}

export interface Unreachable {
  name: string;
  reason: string;
}

export interface ImportPlan {
  reachable: ImportEntry[];
  unreachable: Unreachable[];
}

const THIS_MACHINE = 'local://this-machine';
const TAILNET = /^(tailscale|ts):\/\//i;

export function isTailnetHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) return Number(v4[1]) === 100 && Number(v4[2]) >= 64 && Number(v4[2]) <= 127;
  if (h.startsWith('fd7a:115c:a1e0:')) return true;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net\.?$/.test(h);
}

export function planImport(entries: unknown[]): ImportPlan {
  const plan: ImportPlan = { reachable: [], unreachable: [] };
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const fingerprint = typeof entry.fingerprint === 'string' ? entry.fingerprint : '';
    const host = typeof entry.host === 'string' ? entry.host : '';
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : host || t('native.machines.a_machine');
    if (fingerprint === THIS_MACHINE) continue;
    const skip = (reason: string) => plan.unreachable.push({ name, reason });
    if (fingerprint.toLowerCase().startsWith('ssh://')) {
      skip(t('native.machines.skip_ssh'));
      continue;
    }
    if (TAILNET.test(fingerprint)) {
      const address = parseAddress(fingerprint);
      if (address) plan.reachable.push({ name, ...address });
      else skip(t('native.machines.skip_unreadable'));
      continue;
    }
    const address = isTailnetHost(host) ? parseAddress(host) : null;
    if (address) plan.reachable.push({ name, host: address.host, port: DEFAULT_PORT });
    else skip(t('native.machines.skip_paired'));
  }
  return plan;
}
