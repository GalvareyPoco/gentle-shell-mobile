import { t } from '../i18n';

type Rec = Record<string, unknown>;

export const CHANNELS = ['release', 'main', 'bundled', 'gentle-ai-managed', 'unknown'] as const;
export const STATES = ['update_available', 'up_to_date', 'unknown'] as const;

export type ShellChannel = (typeof CHANNELS)[number];
export type UpdateState = (typeof STATES)[number];

export interface ShellUpdate {
  current: string | null;
  latest: string | null;
  channel: ShellChannel;
  state: UpdateState;
  command: string | null;
  checkedAt: string | null;
}

export interface PiUpdate {
  current: string | null;
  latest: string | null;
  state: UpdateState;
  command: string;
  checkedAt: string | null;
}

export interface UpdateStatus {
  refreshed: boolean;
  offline: boolean;
  gentleShell: ShellUpdate;
  pi: PiUpdate;
}

export interface UpdateOffer {
  current: string | null;
  latest: string;
  notesUrl: string;
}

function object(value: unknown, what: string): Rec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('native.protocol.must_be_object', { field: what }));
  return value as Rec;
}

function optionalText(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(t('native.protocol.must_be_text', { field: what }));
  return value;
}

function closed<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw new Error(t('native.protocol.must_be_one_of', { field: what, allowed: allowed.join(', ') }));
  return value as T;
}

export function parseUpdateStatus(data: unknown): UpdateStatus {
  const d = object(data, 'updateStatus');
  const s = object(d.gentleShell, 'gentleShell');
  const p = object(d.pi, 'pi');
  if (typeof p.command !== 'string') throw new Error(t('native.protocol.must_be_text', { field: 'pi.command' }));
  return {
    refreshed: d.refreshed === true,
    offline: d.offline === true,
    gentleShell: {
      current: optionalText(s.current, 'gentleShell.current'),
      latest: optionalText(s.latest, 'gentleShell.latest'),
      channel: closed(s.channel, CHANNELS, 'gentleShell.channel'),
      state: closed(s.state, STATES, 'gentleShell.state'),
      command: optionalText(s.command, 'gentleShell.command'),
      checkedAt: optionalText(s.checkedAt, 'gentleShell.checkedAt'),
    },
    pi: {
      current: optionalText(p.current, 'pi.current'),
      latest: optionalText(p.latest, 'pi.latest'),
      state: closed(p.state, STATES, 'pi.state'),
      command: p.command,
      checkedAt: optionalText(p.checkedAt, 'pi.checkedAt'),
    },
  };
}

export function stableParts(version: unknown): [string, string, string] | null {
  if (typeof version !== 'string') return null;
  const parts = version.split('.');
  if (parts.length !== 3) return null;
  const valid = (p: string) => /^[0-9]+$/.test(p) && (p === '0' || !p.startsWith('0'));
  return parts.every(valid) ? [parts[0], parts[1], parts[2]] : null;
}

/** By length, then digits, so a long part never rounds. */
export function isNewer(latest: string, current: string): boolean {
  const l = stableParts(latest);
  const c = stableParts(current);
  if (!l || !c) return false;
  for (let i = 0; i < 3; i++) {
    if (l[i] === c[i]) continue;
    return l[i].length !== c[i].length ? l[i].length > c[i].length : l[i] > c[i];
  }
  return false;
}

export function shellNotesUrl(version: string): string {
  return `https://github.com/Gentleman-Programming/gentle-shell/releases/tag/v${version}`;
}

export function engramNotesUrl(version: string): string {
  return `https://github.com/Gentleman-Programming/engram/releases/tag/v${version}`;
}

function isManaged(channel: ShellChannel): boolean {
  return channel === 'gentle-ai-managed';
}

export function offerFromStatus(status: UpdateStatus, skipped: string | null): UpdateOffer | null {
  const shell = status.gentleShell;
  if (shell.state !== 'update_available' || (shell.channel !== 'release' && shell.channel !== 'bundled')) return null;
  const { current, latest } = shell;
  if (!current || !latest || !stableParts(current) || latest === skipped || !isNewer(latest, current)) return null;
  return { current, latest, notesUrl: shellNotesUrl(latest) };
}

export function offerFromLatest(latest: string | null, skipped: string | null): UpdateOffer | null {
  if (!latest || !stableParts(latest) || latest === skipped) return null;
  return { current: null, latest, notesUrl: shellNotesUrl(latest) };
}

export function piUpdateAvailable(status: UpdateStatus): boolean {
  return !isManaged(status.gentleShell.channel) && status.pi.state === 'update_available';
}

export function versionsLine(status: UpdateStatus | null): string {
  const parts: string[] = [];
  if (status?.gentleShell.current) parts.push(`gentle-shell ${status.gentleShell.current}`);
  if (status?.pi.current) parts.push(`pi ${status.pi.current}`);
  return parts.length ? parts.join(' · ') : t('session.view.unknown');
}

function upToDate(current: string | null): string {
  return current ? `${t('updates.status.up_to_date')} (${current})` : t('updates.status.up_to_date');
}

function notChecked(offline: boolean, checkedAt: string | null): string {
  if (offline) return t('updates.status.offline');
  return checkedAt === null ? t('updates.status.not_checked_yet') : t('updates.status.couldnt_check');
}

function channelLabel(channel: ShellChannel): string {
  return t(
    (
      {
        release: 'updates.status.channel_release',
        main: 'updates.status.channel_main',
        bundled: 'updates.status.channel_bundled',
        'gentle-ai-managed': 'updates.status.channel_managed',
        unknown: 'updates.status.channel_unknown',
      } as const
    )[channel],
  );
}

export function checkedAtLabel(at: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at) && at.endsWith('Z') ? `${at.slice(0, 10)} ${at.slice(11, 16)} UTC` : at;
}

export function statusRows(status: UpdateStatus): [string, string][] {
  const shell = status.gentleShell;
  const managed = isManaged(shell.channel);
  const rows: [string, string][] = [[t('updates.status.channel'), channelLabel(shell.channel)]];
  let shellState: string;
  if (managed) shellState = t('updates.status.updated_by_gentle_ai');
  else if (shell.state === 'up_to_date') shellState = upToDate(shell.current);
  else if (shell.state === 'update_available') {
    if (shell.latest && shell.channel === 'main') shellState = `${t('updates.status.newer_commit')} ${shell.latest} ${t('updates.status.on_main')}`;
    else if (shell.latest) shellState = `${shell.latest} ${t('updates.status.available')}`;
    else shellState = t('updates.status.update_available');
  } else shellState = notChecked(status.offline, shell.checkedAt);
  rows.push([t('updates.status.gentle_shell'), shellState]);
  if (shell.command) rows.push([t('updates.status.update_command'), shell.command]);
  const pi = status.pi;
  let piState: string;
  if (pi.state === 'up_to_date') piState = upToDate(pi.current);
  else if (pi.state === 'update_available') {
    const latest = pi.latest ?? t('updates.status.newer_version');
    const current = pi.current ? ` (${t('updates.status.you_have')} ${pi.current})` : '';
    piState = `${latest} ${t('updates.status.available')}${current} · ${t('updates.status.run')} \`${pi.command}\``;
  } else if (!status.offline && pi.checkedAt === null && shell.checkedAt !== null) piState = t('updates.status.pi_only_bundled');
  else piState = notChecked(status.offline, pi.checkedAt);
  rows.push([t('updates.status.pi'), piState]);
  if (shell.checkedAt) rows.push([t('updates.status.last_checked'), checkedAtLabel(shell.checkedAt)]);
  return rows;
}

export function lastOutputLines(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-8);
}

export function installedVersion(output: string, target: string): string {
  const said = /Gentle Shell (\d+\.\d+\.\d+)(?![\d.]*\d)/.exec(output)?.[1];
  return said && stableParts(said) ? said : target;
}
