import { t } from '../i18n';
import { subscriptionName } from './names';

type Rec = Record<string, unknown>;

export interface ProviderInfo {
  id: string;
  name: string;
  baseUrl?: string | null;
  configured: boolean;
  source: string | null;
  oauth: { label: string; subscription: boolean } | null;
  apiKey: { interactive: boolean } | null;
  install?: true;
  checking?: true;
}

const PROGRAMS = new Map([
  ['claude-code', 'Claude Code'],
  ['antigravity', 'Antigravity'],
]);

export const programOf = (p: Pick<ProviderInfo, 'id' | 'name'>): string => PROGRAMS.get(p.id) ?? p.name;

export const shownName = (p: Pick<ProviderInfo, 'id' | 'name'>): string => subscriptionName(p.id) ?? p.name;

export type AuthPrompt =
  | { type: 'text' | 'secret' | 'manual_code'; message: string; placeholder: string | null }
  | { type: 'select'; message: string; options: { id: string; label: string; description: string | null }[] };

export type AuthEvent =
  | { type: 'info' | 'progress'; message: string }
  | { type: 'auth_url'; url: string; instructions: string | null }
  | { type: 'device_code'; userCode: string; verificationUri: string }
  | { type: 'other' };

export type LoginMessage =
  | { type: 'ready' }
  | { type: 'providers'; providers: ProviderInfo[] }
  | { type: 'prompt'; id: number; prompt: AuthPrompt }
  | { type: 'prompt_dismissed'; id: number }
  | { type: 'event'; event: AuthEvent }
  | { type: 'done'; provider: string | null }
  | { type: 'error'; message: string };

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const id = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

function provider(raw: unknown): ProviderInfo | null {
  const p = (raw ?? {}) as Rec;
  if (typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.configured !== 'boolean') return null;
  const oauth = p.oauth && typeof p.oauth === 'object' ? (p.oauth as Rec) : null;
  const apiKey = p.apiKey && typeof p.apiKey === 'object' ? (p.apiKey as Rec) : null;
  if (oauth && (typeof oauth.label !== 'string' || typeof oauth.subscription !== 'boolean')) return null;
  if (apiKey && typeof apiKey.interactive !== 'boolean') return null;
  return {
    id: p.id,
    name: p.name,
    baseUrl: str(p.baseUrl),
    configured: p.configured,
    source: str(p.source),
    oauth: oauth ? { label: oauth.label as string, subscription: oauth.subscription as boolean } : null,
    apiKey: apiKey ? { interactive: apiKey.interactive as boolean } : null,
    ...(p.install === true ? { install: true as const } : {}),
    ...(p.checking === true ? { checking: true as const } : {}),
  };
}

function prompt(raw: unknown): AuthPrompt | null {
  const p = (raw ?? {}) as Rec;
  const message = str(p.message);
  if (message === null) return null;
  switch (p.type) {
    case 'text':
    case 'secret':
    case 'manual_code':
      return { type: p.type, message, placeholder: str(p.placeholder) };
    case 'select': {
      if (!Array.isArray(p.options)) return null;
      const options = p.options.map((o: unknown) => {
        const r = (o ?? {}) as Rec;
        return typeof r.id === 'string' && typeof r.label === 'string' ? { id: r.id, label: r.label, description: str(r.description) } : null;
      });
      if (options.some((o) => o === null)) return null;
      return { type: 'select', message, options: options as { id: string; label: string; description: string | null }[] };
    }
    default:
      return null;
  }
}

function event(raw: unknown): AuthEvent | null {
  const e = (raw ?? {}) as Rec;
  switch (e.type) {
    case 'info':
    case 'progress':
      return str(e.message) === null ? null : { type: e.type, message: e.message as string };
    case 'auth_url':
      return str(e.url) === null ? null : { type: 'auth_url', url: e.url as string, instructions: str(e.instructions) };
    case 'device_code':
      return str(e.userCode) === null || str(e.verificationUri) === null ? null : { type: 'device_code', userCode: e.userCode as string, verificationUri: e.verificationUri as string };
    default:
      return typeof e.type === 'string' ? { type: 'other' } : null;
  }
}

export function parseLoginMessage(raw: unknown): LoginMessage | null {
  const m = (raw ?? {}) as Rec;
  switch (m.type) {
    case 'ready':
      return { type: 'ready' };
    case 'providers': {
      if (!Array.isArray(m.providers)) return null;
      const list = m.providers.map(provider);
      return list.some((p) => p === null) ? null : { type: 'providers', providers: list as ProviderInfo[] };
    }
    case 'prompt': {
      const n = id(m.id);
      const p = prompt(m.prompt);
      return n === null || !p ? null : { type: 'prompt', id: n, prompt: p };
    }
    case 'prompt_dismissed': {
      const n = id(m.id);
      return n === null ? null : { type: 'prompt_dismissed', id: n };
    }
    case 'event': {
      const e = event(m.event);
      return e ? { type: 'event', event: e } : null;
    }
    case 'done':
      return { type: 'done', provider: str(m.provider) };
    case 'error':
      return { type: 'error', message: str(m.message) ?? t('native.providers.failed') };
    default:
      return null;
  }
}

export interface ProviderGroup {
  id: 'signed_in' | 'subscriptions' | 'api_keys';
  providers: ProviderInfo[];
}

export function groupProviders(providers: readonly ProviderInfo[], query: string): ProviderGroup[] {
  const q = query.trim().toLowerCase();
  const isAccount = (p: ProviderInfo) => !!(p.oauth || p.install || p.checking);
  const isSubscription = (p: ProviderInfo) => (p.oauth ? p.oauth.subscription : true);
  const groups: ProviderGroup[] = [
    { id: 'signed_in', providers: [] },
    { id: 'subscriptions', providers: [] },
    { id: 'api_keys', providers: [] },
  ];
  for (const p of providers) {
    if (q && !shownName(p).toLowerCase().includes(q) && !p.id.includes(q)) continue;
    groups[p.configured ? 0 : isAccount(p) ? 1 : 2].providers.push(p);
  }
  groups[1].providers = [...groups[1].providers.filter(isSubscription), ...groups[1].providers.filter((p) => !isSubscription(p))];
  return groups.filter((g) => g.providers.length > 0);
}

function baseHost(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:@]+)/i.exec(url);
  return m ? m[1].toLowerCase() : null;
}

export function providerDetail(p: ProviderInfo): string {
  const parts: string[] = [];
  const signIn = p.oauth?.label ?? (p.configured && p.source && p.source !== 'stored' && p.source !== 'environment' ? `${t('providers.row.via_prefix')} ${p.source}` : null);
  if (signIn) parts.push(signIn);
  const host = baseHost(p.baseUrl);
  if (host) parts.push(host);
  return parts.join(' · ');
}

export function providerInitial(name: string): string {
  const c = Array.from(name).find((ch) => /[\p{L}\p{N}]/u.test(ch));
  return c ? c.toUpperCase() : '?';
}

export function defaultOption(labels: readonly string[]): number | null {
  const i = labels.findIndex((label) =>
    label
      .split('(')
      .slice(1)
      .some((group) => {
        const end = group.indexOf(')');
        return end >= 0 && group.slice(0, end).split(',').some((w) => w.trim().toLowerCase() === 'default');
      }),
  );
  return i < 0 ? null : i;
}
