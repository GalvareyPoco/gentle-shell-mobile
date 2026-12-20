import { t } from '../i18n';

export type StatusCode = 'M' | 'A' | 'D' | 'R' | 'C' | 'T' | 'U' | '?';

export interface FileChange {
  path: string;
  from?: string;
  code: StatusCode;
}

export interface GitStatus {
  staged: FileChange[];
  unstaged: FileChange[];
  untracked: FileChange[];
}

const UNMERGED = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

const change = (path: string, code: string, from?: string): FileChange => (from === undefined ? { path, code: code as StatusCode } : { path, from, code: code as StatusCode });

export function parseStatus(raw: string): GitStatus {
  const out: GitStatus = { staged: [], unstaged: [], untracked: [] };
  const fields = raw.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (field.length < 4) continue;
    const x = field[0];
    const y = field[1];
    const path = field.slice(3);
    if (x === '!' && y === '!') continue;
    if (x === '?' && y === '?') {
      out.untracked.push(change(path, '?'));
      continue;
    }
    const renamed = x === 'R' || x === 'C' || y === 'R' || y === 'C';
    const from = renamed ? fields[++i] : undefined;
    if (UNMERGED.has(x + y)) {
      out.unstaged.push(change(path, 'U'));
      continue;
    }
    if (x !== ' ') out.staged.push(change(path, x, x === 'R' || x === 'C' ? from : undefined));
    if (y !== ' ') out.unstaged.push(change(path, y, y === 'R' || y === 'C' ? from : undefined));
  }
  return out;
}

export interface LineCount {
  added: number;
  removed: number;
}

/**
 * `diff --numstat -z`: `added\tremoved\tpath\0`, a rename as `added\tremoved\t\0old\0new\0`,
 * counted under its new path.
 */
export function parseNumstat(raw: string): Record<string, LineCount> {
  const out: Record<string, LineCount> = {};
  const fields = raw.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const parts = fields[i].split('\t');
    if (parts.length < 3) continue;
    const [added, removed] = parts;
    let path = parts.slice(2).join('\t');
    if (!path) {
      i += 2;
      path = fields[i] ?? '';
    }
    if (path && /^\d+$/.test(added) && /^\d+$/.test(removed)) out[path] = { added: Number(added), removed: Number(removed) };
  }
  return out;
}

export interface Branch {
  name: string;
  commit: string;
  upstream: string | null;
  current: boolean;
}

export interface Branches {
  current: string | null;
  detached: string | null;
  branches: Branch[];
}

const isDetachedEntry = (name: string, current: boolean) => current && name.startsWith('(') && name.endsWith(')') && name.includes(' ');

export function parseBranches(raw: string): Branches {
  const out: Branches = { current: null, detached: null, branches: [] };
  for (const line of raw.split('\n')) {
    const [head, name, commit = '', upstream = ''] = line.split('\0');
    if (!name) continue;
    const current = head === '*';
    if (isDetachedEntry(name, current)) {
      out.detached = commit || null;
      continue;
    }
    if (current) out.current = name;
    out.branches.push({ name, commit, upstream: upstream || null, current });
  }
  return out;
}

export interface Commit {
  hash: string;
  short: string;
  author: string;
  time: number | null;
  subject: string;
}

export function parseLog(raw: string): Commit[] {
  const out: Commit[] = [];
  for (const record of raw.split('\x1e')) {
    const fields = record.replace(/^\n/, '').split('\0');
    if (fields.length < 5 || !fields[0]) continue;
    const [hash, short, author, seconds, ...subject] = fields;
    const time = /^\d+$/.test(seconds) ? Number(seconds) * 1000 : null;
    out.push({ hash, short, author, time, subject: subject.join('\0') });
  }
  return out;
}

type Unit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';
const plural = (n: number, unit: Unit) => t.n(`native.git.ago.${unit}`, n);

export function relativeTime(time: number | null, now = Date.now()): string {
  if (time === null || !Number.isFinite(time)) return t('native.git.date_unknown');
  const seconds = Math.max(0, Math.floor((now - time) / 1000));
  if (seconds < 60) return t('date.relative.just_now');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days === 1) return t('native.git.yesterday');
  if (days < 14) return plural(days, 'day');
  if (days < 60) return plural(Math.floor(days / 7), 'week');
  if (days < 365) return plural(Math.floor(days / 30), 'month');
  return plural(Math.floor(days / 365), 'year');
}
