import { t } from '../i18n';

type Rec = Record<string, unknown>;

export interface AssetStatus {
  stale: number;
  userOverrides: number;
  activeAgentOverrides: number;
}

export interface ShellStatus {
  persona: string;
  devBinary: { state: 'inactive' | 'active' | 'invalid'; sha256Prefix: string | null };
  assets: { delegation: AssetStatus; review: AssetStatus };
  modelConfig: { global: 'present' | 'missing'; routing: 'missing' | 'invalid' | 'valid' };
  severity: 'info' | 'warning';
}

function object(value: unknown, what: string): Rec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('native.protocol.must_be_object', { field: what }));
  return value as Rec;
}

function closed<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw new Error(t('native.protocol.must_be_one_of', { field: what, allowed: allowed.join(', ') }));
  return value as T;
}

function count(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error(t('native.protocol.must_be_whole', { field: what }));
  return value;
}

function assets(value: unknown, what: string): AssetStatus {
  const a = object(value, what);
  return { stale: count(a.stale, `${what}.stale`), userOverrides: count(a.userOverrides, `${what}.userOverrides`), activeAgentOverrides: count(a.activeAgentOverrides, `${what}.activeAgentOverrides`) };
}

export function parseShellStatus(data: unknown): ShellStatus {
  const d = object(data, 'status');
  if (typeof d.persona !== 'string') throw new Error(t('native.protocol.must_be_text', { field: 'persona' }));
  const dev = object(d.devBinary, 'devBinary');
  const prefix = dev.sha256Prefix;
  if (prefix !== null && prefix !== undefined && typeof prefix !== 'string') throw new Error(t('native.protocol.must_be_text', { field: 'sha256Prefix' }));
  const a = object(d.assets, 'assets');
  const m = object(d.modelConfig, 'modelConfig');
  return {
    persona: d.persona,
    devBinary: { state: closed(dev.state, ['inactive', 'active', 'invalid'] as const, 'devBinary.state'), sha256Prefix: typeof prefix === 'string' ? prefix : null },
    assets: { delegation: assets(a.delegation, 'assets.delegation'), review: assets(a.review, 'assets.review') },
    modelConfig: { global: closed(m.global, ['present', 'missing'] as const, 'modelConfig.global'), routing: closed(m.routing, ['missing', 'invalid', 'valid'] as const, 'modelConfig.routing') },
    severity: closed(d.severity, ['info', 'warning'] as const, 'severity'),
  };
}

export function warns(status: ShellStatus): boolean {
  return status.severity === 'warning';
}

function assetWords(owner: string, asset: AssetStatus): string {
  const parts: string[] = [];
  if (asset.stale > 0) parts.push(`${asset.stale} ${t('settings.general.status.stale')} (/gentle:install-${owner} --force)`);
  if (asset.userOverrides > 0) parts.push(`${asset.userOverrides} ${t('settings.general.status.replaced')}`);
  if (asset.activeAgentOverrides > 0) parts.push(`${asset.activeAgentOverrides} ${t('settings.general.status.shadowed')}`);
  return parts.length ? parts.join(' · ') : t('settings.general.status.up_to_date');
}

export function statusRows(status: ShellStatus): [string, string][] {
  const { state, sha256Prefix } = status.devBinary;
  const devBinary =
    state === 'inactive'
      ? t('settings.general.status.dev_not_overridden')
      : state === 'invalid'
        ? t('settings.general.status.dev_unusable')
        : sha256Prefix
          ? `${t('settings.general.status.dev_override')} (sha256 ${sha256Prefix}…)`
          : t('settings.general.status.dev_override');
  const routing = t(({ valid: 'settings.general.status.valid', invalid: 'settings.general.status.invalid', missing: 'settings.general.status.not_saved' } as const)[status.modelConfig.routing]);
  const global = t(status.modelConfig.global === 'present' ? 'settings.general.status.present' : 'settings.general.status.missing');
  return [
    [t('settings.general.status.persona'), status.persona],
    [t('settings.general.status.dev_binary'), devBinary],
    [t('settings.general.status.delegation_assets'), assetWords('delegation', status.assets.delegation)],
    [t('settings.general.status.review_assets'), assetWords('review', status.assets.review)],
    [t('settings.general.status.models'), `models.json ${global} · ${t('native.settings.routing')} ${routing}`],
  ];
}
