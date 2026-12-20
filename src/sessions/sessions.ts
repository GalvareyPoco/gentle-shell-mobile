import { formatRelative, t, type TextKey } from '../i18n';

type Rec = Record<string, unknown>;

export interface SavedSession {
  id: string;
  name: string | null;
  modified: number;
  messageCount: number | null;
  firstMessage: string;
  project: string;
  current: boolean;
}

export type SessionsScope = 'project' | 'all';

export const PAGE = 50;
export const MAX_ROWS = 200;

const TEXT_KEYS = {
  title: 'sessions.title',
  placeholder: 'sessions.filter.placeholder',
  project: 'sessions.scope.project',
  scope: 'sessions.scope',
  all: 'sessions.scope.all',
  sectionAll: 'sessions.section.all',
  subtitleAll: 'sessions.subtitle.all',
  reload: 'sessions.reload',
  loading: 'sessions.loading',
  emptyProject: 'sessions.empty.project',
  emptyAll: 'sessions.empty.all',
  emptyFilteredMore: 'sessions.empty.filtered_more',
  emptyFiltered: 'sessions.empty.filtered',
  more: 'sessions.more.button',
  hidden: 'sessions.more.hidden',
  current: 'sessions.row.current',
  newSession: 'sessions.new',
  switchCancelled: 'sessions.error.switch_cancelled',
  remoteDown: 'sessions.error.remote_down',
  remoteUnserved: 'sessions.error.remote_unserved',
  remoteFailed: 'sessions.error.remote_failed',
  remoteElsewhere: 'sessions.error.remote_elsewhere',
} as const satisfies Record<string, TextKey>;

export const TEXT: Readonly<Record<keyof typeof TEXT_KEYS, string>> = Object.defineProperties(
  {} as Record<keyof typeof TEXT_KEYS, string>,
  Object.fromEntries(Object.entries(TEXT_KEYS).map(([name, key]) => [name, { enumerable: true, get: () => t(key) }])),
);

export const machineText = (text: string, machine: string, reason = ''): string => text.split('{machine}').join(machine).replace('{reason}', reason);

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseSessionList(data: unknown): { sessions: SavedSession[]; nextCursor: string | null } {
  const d = (data ?? {}) as Rec;
  const list = Array.isArray(d.sessions) ? d.sessions : [];
  const sessions = list
    .filter((s): s is Rec => !!s && typeof s === 'object' && typeof (s as Rec).id === 'string' && !!(s as Rec).id)
    .map((s) => ({
      id: s.id as string,
      name: typeof s.name === 'string' ? s.name : null,
      modified: num(s.modified) ?? 0,
      messageCount: num(s.messageCount),
      firstMessage: str(s.firstMessage),
      project: str(s.project) || 'unknown',
      current: s.current === true,
    }));
  return { sessions, nextCursor: typeof d.nextCursor === 'string' && d.nextCursor ? d.nextCursor : null };
}

export function firstLine(text: string, max: number): string {
  const lines = text.split('\n');
  const line = (lines[0] ?? '').replace(/\r$/, '');
  const chars = [...line];
  if (chars.length > max) return `${chars.slice(0, max).join('')}…`;
  return lines.length > 1 ? `${line} …` : line;
}

const FILES_HEADER = 'Attached files:';

export function attachmentsSummary(message: string): string {
  const lines = message.trimEnd().split('\n').map((l) => l.replace(/\r$/, ''));
  const files: string[] = [];
  let i = lines.length;
  while (i > 0 && lines[i - 1].startsWith('- ') && lines[i - 1].length > 2) {
    files.unshift(lines[i - 1].slice(2));
    i--;
  }
  if (!files.length || i === 0 || lines[i - 1] !== FILES_HEADER) return message.trimEnd();
  const body = lines.slice(0, i - 1).join('\n').trim();
  if (body) return body;
  return files.map((f) => f.split(/[/\\]/).pop() ?? f).join(', ');
}

export function listedTitle(name: string | null, firstMessage: string): string {
  return firstLine((name ?? attachmentsSummary(firstMessage)).trim(), 120);
}

export function firstMessageLine(first: string): string {
  return firstLine(attachmentsSummary(first).trim(), 90);
}

export function listedMatches(query: string, name: string | null, firstMessage: string, project: string): boolean {
  return !query || [name, firstMessage, project].some((t) => t != null && t.toLowerCase().includes(query));
}

export function projectName(cwd: string): string {
  const parts = cwd.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? 'unknown';
}

export function relativeTime(now: number, then: number): string {
  return formatRelative(now, then);
}

export interface RowText {
  title: string;
  titled: boolean;
  subtitle: string;
  meta: string;
  elsewhere: boolean;
}

export function rowText(entry: SavedSession, at: { scope: SessionsScope; cwd: string; now: number }): RowText {
  const elsewhere = entry.project !== projectName(at.cwd);
  const subtitle: string[] = [];
  if (elsewhere || at.scope === 'all') subtitle.push(entry.project);
  if (entry.name != null) subtitle.push(firstMessageLine(entry.firstMessage));
  const meta: string[] = [];
  if (entry.messageCount != null) meta.push(`${entry.messageCount} ${t.n('sessions.row.messages', entry.messageCount)}`);
  meta.push(relativeTime(at.now, entry.modified));
  return {
    title: listedTitle(entry.name, entry.firstMessage),
    titled: entry.name != null || entry.messageCount !== 0,
    subtitle: subtitle.join(' · '),
    meta: meta.join(' · '),
    elsewhere,
  };
}

export function switchScope(scope: SessionsScope, entry: SavedSession, cwd: string): { scope?: 'project' } | null {
  if (scope === 'project') return {};
  return entry.project === projectName(cwd) ? { scope: 'project' } : null;
}
