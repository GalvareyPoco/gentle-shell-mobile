import { formatShortDate, t, t as translate, type TextKey } from '../i18n';
import type { SessionEntry } from '../relay/protocol';
import { colors } from '../theme';
import { formatTokens } from './controls';

type Rec = Record<string, unknown>;
const recs = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter((x): x is Rec => !!x && typeof x === 'object') : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const USAGE_KEYS = {
  title: 'usage.title',
  subtitleSubscription: 'usage.subtitle.subscription',
  subtitleStats: 'usage.subtitle.stats',
  tabSubscription: 'usage.tab.subscription',
  tabStats: 'usage.tab.stats',
  refresh: 'usage.refresh',
  fromShell: 'usage.status.from_shell',
  loadingSubscription: 'usage.loading.subscription',
  loadingStats: 'usage.loading.stats',
  errorRead: 'usage.error.read',
  subscriptions: 'usage.section.subscriptions',
  emptyReported: 'usage.empty.reported',
  range: 'usage.stats.range',
  metric: 'usage.stats.metric',
  models: 'usage.stats.models',
  providers: 'usage.stats.providers',
  projects: 'usage.stats.projects',
  empty: 'usage.stats.empty',
  inUse: 'usage.card.in_use',
  limitReached: 'usage.card.limit_reached',
} as const satisfies Record<string, TextKey>;

export const USAGE_TEXT: Readonly<Record<keyof typeof USAGE_KEYS, string>> = Object.defineProperties(
  {} as Record<keyof typeof USAGE_KEYS, string>,
  Object.fromEntries(Object.entries(USAGE_KEYS).map(([name, key]) => [name, { enumerable: true, get: () => t(key) }])),
);

/** The session Usage asks on a machine when no tab is shown: a working one, else the first. */
export function pickSession(sessions: readonly SessionEntry[]): SessionEntry | null {
  return sessions.find((s) => s.state === 'working') ?? sessions[0] ?? null;
}

export function resetText(at: unknown, now = Date.now()): string {
  if (typeof at !== 'number' || !Number.isFinite(at)) return '';
  const ms = at < 1e12 ? at * 1000 : at;
  const s = Math.floor((ms - now) / 1000);
  if (s <= 0) return t('native.usage.resets_now');
  if (s < 3600) return t('native.usage.resets_in', { time: `${Math.max(1, Math.round(s / 60))}m` });
  if (s < 86400) return t('native.usage.resets_in', { time: `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` });
  return t('native.usage.resets_in', { time: `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` });
}

const PROVIDER_WORDS = ['AI', 'API', 'AWS', 'GCP', 'GLM', 'GPT', 'LLM', 'xAI', 'DeepSeek', 'GitHub', 'OpenAI', 'OpenCode', 'OpenRouter'];

export function humanizeProvider(id: string): string {
  const words = id.split(/[-_]/).filter(Boolean);
  if (!words.length) return id;
  return words.map((w) => PROVIDER_WORDS.find((k) => k.toLowerCase() === w.toLowerCase()) ?? w[0].toUpperCase() + w.slice(1)).join(' ');
}

export function providerTitle(id: string): string {
  switch (id) {
    case 'codex':
    case 'openai-codex':
      return 'ChatGPT · Codex';
    case 'openai':
      return 'OpenAI · ChatGPT';
    case 'claude':
    case 'anthropic':
      return 'Anthropic · Claude';
    case 'claude-bridge':
      return 'Claude Code · bridge';
    case 'nan':
      return 'NaN Cloud';
    default:
      return humanizeProvider(id);
  }
}

/** One account behind several provider ids. */
function alias(provider: string): string | null {
  if (provider === 'codex' || provider === 'openai-codex') return 'codex';
  if (provider === 'claude' || provider === 'anthropic' || provider === 'claude-bridge') return 'claude';
  if (provider === 'openai' || provider === 'nan') return provider;
  return null;
}

export function sameSubscription(a: string, b: string): boolean {
  const x = alias(a);
  const y = alias(b);
  return x !== null || y !== null ? x === y : a === b;
}

export function barTone(percent: number): string {
  if (percent >= 95) return colors.danger;
  if (percent >= 80) return colors.warning;
  return percent >= 50 ? colors.accent : colors.success;
}

export function updatedLine(fetchedAt: number, now: number): string {
  const minutes = Math.floor((now - fetchedAt) / 60_000);
  return minutes < 1 ? t('usage.card.updated_now') : `${t('usage.card.updated_prefix')} ${minutes}${t('usage.card.updated_suffix')}`;
}

export type Tone = 'info' | 'warning' | 'danger' | 'muted';

export type CardStatusId = 'pending' | 'stale' | 'error' | 'unavailable';

export type TileId = 'tokens' | 'cost' | 'sessions' | 'messages' | 'active_days';

export interface CardWindow {
  label: string;
  percent: number;
  text: string;
  reset: string;
}

export interface SubscriptionCard {
  id: string;
  title: string;
  inUse: boolean;
  plan: string | null;
  status: { id: CardStatusId; label: string; tone: Tone } | null;
  refresh: string | null;
  updated: string | null;
  note: string | null;
  noteTone: Tone;
  limits: { name: string; reached: boolean; windows: CardWindow[] }[];
}

export function subscriptionCards(data: unknown, sessionProvider: string | null, now = Date.now()): SubscriptionCard[] {
  const cards = recs((data as Rec | null)?.providers)
    .filter((p) => str(p.provider))
    .map((p): SubscriptionCard => {
      const id = str(p.provider);
      const limits = recs(p.limits).map((l) => ({
        name: str(l.name),
        reached: l.limitReached === true,
        windows: recs(l.windows).map((w) => {
          const percent = Math.max(0, num(w.usedPercent) ?? 0);
          return { label: str(w.label) || 'period', percent, text: `${Math.round(percent)}%`, reset: resetText(w.resetAt, now) };
        }),
      }));
      const has = limits.length > 0;
      const status = str(p.status);
      const fetchedAt = num(p.fetchedAt);
      const card: SubscriptionCard = {
        id,
        title: providerTitle(id),
        inUse: !!sessionProvider && sameSubscription(sessionProvider, id),
        plan: typeof p.plan === 'string' && p.plan ? p.plan : null,
        status: null,
        refresh: p.refresh === 'unsupported' ? t('usage.card.refresh_unsupported') : p.refresh === 'out_of_scope' ? t('usage.card.refresh_out_of_scope') : null,
        updated: null,
        note: null,
        noteTone: 'muted',
        limits: [],
      };
      switch (status) {
        case 'ok':
          if (!has) return { ...card, note: t('usage.card.provider_no_windows') };
          return { ...card, limits, updated: updatedLine(fetchedAt ?? now, now) };
        case 'pending':
          return { ...card, status: { id: 'pending', label: t('usage.card.status.pending'), tone: 'info' }, ...(has ? { limits } : { note: t('usage.card.fetching') }) };
        case 'stale':
          return { ...card, status: { id: 'stale', label: t('usage.card.status.stale'), tone: 'warning' }, ...(has ? { limits } : { note: t('usage.card.nothing_reported') }) };
        case 'failed':
          return { ...card, plan: null, status: { id: 'error', label: t('usage.card.status.error'), tone: 'danger' }, note: t('usage.card.read_failed'), noteTone: 'danger' };
        default:
          return { ...card, plan: null, status: { id: 'unavailable', label: t('usage.card.status.unavailable'), tone: 'muted' }, note: t('usage.card.unavailable') };
      }
    });
  return [...cards.filter((c) => c.inUse), ...cards.filter((c) => !c.inUse)];
}

export type StatsRange = 'all' | '30d' | '7d';
const range = (value: StatsRange) => ({
  value,
  get label() {
    return t(`usage.stats.range.${value}`);
  },
});

export const RANGES: readonly { value: StatsRange; readonly label: string }[] = [range('all'), range('30d'), range('7d')];

export function formatStatsCost(cost: number): string {
  if (cost <= 0) return '$0';
  return cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`;
}

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shortDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return m && d ? formatShortDate(Math.floor(Date.UTC(y || 1970, m - 1, d) / 86_400_000)) : key;
}

export interface StatsRow {
  name: string;
  messages: string;
  tokens: string;
  cost: string;
  share: string;
}

export interface StatsSummary {
  tiles: { id: TileId; label: string; value: string }[];
  details: { label: string; value: string }[];
  days: { day: string; tokens: number; cost: number }[];
  /** Every day carries its cost (Gentle Shell 5.0.0 on): the Cost metric is offered. */
  dayCost: boolean;
  models: StatsRow[];
  providers: StatsRow[] | null;
  projects: { name: string; sessions: string; messages: string; tokens: string; cost: string }[];
  notes: string[];
}

const pct = (share: unknown) => `${Math.round((num(share) ?? 0) * 100)}%`;
const row = (r: Rec, name: string): StatsRow => ({ name, messages: String(num(r.messages) ?? 0), tokens: formatTokens(num(r.tokens) ?? 0), cost: formatStatsCost(num(r.cost) ?? 0), share: pct(r.share) });

export function statsSummary(data: unknown, range: StatsRange, now = Date.now()): StatsSummary {
  const tr = translate;
  const d = (data ?? {}) as Rec;
  const t = (d.totals ?? {}) as Rec;
  const byDay = recs(d.byDay);
  const n = (v: unknown) => num(v) ?? 0;
  const chartDays = range === '7d' ? 7 : 30;
  const days = Array.from({ length: chartDays }, (_, i) => ({ day: dayKey(now - (chartDays - 1 - i) * 86_400_000), tokens: 0, cost: 0 }));
  for (const day of byDay) {
    const slot = days.find((x) => x.day === str(day.day));
    if (slot) {
      slot.tokens += n(day.tokens);
      slot.cost += n(day.cost);
    }
  }
  const providers = Array.isArray(d.byProvider) ? recs(d.byProvider).map((p) => row(p, str(p.provider))) : null;
  const truncated = (d.truncated ?? {}) as Rec;
  const notes: string[] = [];
  if (truncated.byModel === true) notes.push(tr('usage.stats.notes.only_models'));
  if (truncated.byProject === true) notes.push(tr('usage.stats.notes.only_projects'));
  if (truncated.byProvider === true) notes.push(tr('usage.stats.notes.only_providers'));
  if (truncated.byDay === true) notes.push(tr('usage.stats.notes.active_days'));
  return {
    tiles: [
      { id: 'tokens', label: tr('usage.stats.tile.tokens'), value: formatTokens(n(t.totalTokens)) },
      { id: 'cost', label: tr('usage.stats.tile.cost'), value: formatStatsCost(n(t.cost)) },
      { id: 'sessions', label: tr('usage.stats.tile.sessions'), value: String(n(t.sessions)) },
      { id: 'messages', label: tr('usage.stats.tile.messages'), value: String(n(t.messages)) },
      { id: 'active_days', label: tr('usage.stats.tile.active_days'), value: String(byDay.filter((x) => n(x.tokens) > 0).length) },
    ],
    details: [
      { label: tr('usage.stats.detail.input'), value: formatTokens(n(t.inputTokens)) },
      { label: tr('usage.stats.detail.output'), value: formatTokens(n(t.outputTokens)) },
      { label: tr('usage.stats.detail.cache_read'), value: formatTokens(n(t.cacheReadTokens)) },
      { label: tr('usage.stats.detail.cache_write'), value: formatTokens(n(t.cacheWriteTokens)) },
    ],
    days,
    dayCost: byDay.every((x) => num(x.cost) != null) && (providers !== null || byDay.length > 0),
    models: recs(d.byModel).map((m) => row(m, str(m.model))),
    providers,
    projects: recs(d.byProject).map((p) => ({ name: str(p.name), sessions: String(n(p.sessions)), messages: String(n(p.messages)), tokens: formatTokens(n(p.tokens)), cost: formatStatsCost(n(p.cost)) })),
    notes,
  };
}
