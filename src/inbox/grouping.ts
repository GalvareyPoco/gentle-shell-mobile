import { formatClock, formatShortDate, t } from '../i18n';
import type { SessionEntry } from '../relay/protocol';

export type GroupId = 'need' | 'error' | 'working' | 'offline' | 'open';

const TAGS = {
  need: 'bots.status.waiting',
  error: 'settings.notifications.tone_error',
  working: 'bots.status.working',
  offline: 'phone.ui.tag_offline',
  open: 'native.status.open',
} as const satisfies Record<GroupId, string>;

export function tagOf(group: GroupId): string {
  const key = TAGS[group];
  return key ? t(key) : '';
}

export interface SessionStatus {
  short: string;
  detail: string;
  tone: 'working' | 'waiting' | 'error' | 'asleep' | 'quiet';
}

const ACTIVITIES = ['working', 'idle', 'waiting', 'error'] as const;
const clock = formatClock;

const localDay = (ms: number, offsetSecs: number) => Math.floor((Math.floor(ms / 1000) + offsetSecs) / 86_400);

const dayLabel = (day: number) => formatShortDate(day);

/**
 * The status of a session its server lists (`state`, `since`, `error`, `restored`, `hibernated`);
 * `lastSeen` (Unix ms) is when its machine became unreachable, if it is.
 */
export function sessionStatus(
  session: Pick<SessionEntry, 'state' | 'since' | 'error' | 'restored'> & { hibernated?: boolean },
  lastSeen: number | null,
  now: number,
  offsetSecs: number,
): SessionStatus | null {
  const activity = ACTIVITIES.find((a) => a === session.state);
  if (!activity) return null;
  const at = (ms: number) => {
    const time = clock(ms, offsetSecs);
    const day = localDay(ms, offsetSecs);
    return day === localDay(now, offsetSecs) ? time : `${dayLabel(day)} ${time}`;
  };
  const failure = () => t('native.status.stopped_why', { why: session.error ?? t('native.status.agent_ended') });
  if (lastSeen != null) {
    const was = session.hibernated
      ? t('native.status.asleep')
      : { working: t('native.status.was_working'), waiting: t('native.status.was_waiting'), idle: t('bots.state.idle'), error: failure() }[activity];
    const seen = t('native.status.last_seen', { time: at(lastSeen) });
    return { short: seen, detail: t('native.status.unreachable_detail', { was, seen }), tone: 'quiet' };
  }
  const since = typeof session.since === 'number' ? t('native.status.since', { time: at(session.since) }) : '';
  if (session.hibernated) return { short: t('native.status.asleep'), detail: `${t('native.status.asleep')}${since}`, tone: 'asleep' };
  switch (activity) {
    case 'working':
      return { short: t('palette.activity.working'), detail: `${t('palette.activity.working')}${since}`, tone: 'working' };
    case 'waiting':
      return { short: t('native.status.waiting'), detail: `${t('native.status.waiting')}${since}`, tone: 'waiting' };
    case 'idle':
      return session.restored
        ? { short: t('native.status.restored'), detail: t('native.status.restored_detail', { since }), tone: 'quiet' }
        : { short: t('bots.state.idle'), detail: `${t('bots.state.idle')}${since}`, tone: 'quiet' };
    default:
      return { short: t('bots.state.failed'), detail: `${failure()}${since}`, tone: 'error' };
  }
}

export function basename(path: string | undefined): string {
  if (!path) return '';
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function titleOf(session: SessionEntry): string {
  return session.title.trim() || basename(session.cwd) || t('native.session.untitled');
}

export function ago(since: number | undefined, now: number): string {
  if (typeof since !== 'number' || !Number.isFinite(since) || since <= 0) return '';
  const s = Math.max(0, Math.round((now - since) / 1000));
  if (s < 60) return t('notices.ago.now');
  if (s < 3600) return `${Math.floor(s / 60)}${t('date.relative.minutes')}`;
  if (s < 86400) return `${Math.floor(s / 3600)}${t('date.relative.hours')}`;
  return `${Math.floor(s / 86400)}${t('date.relative.days')}`;
}
