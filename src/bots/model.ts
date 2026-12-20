import { t, type TextKey } from '../i18n';
import { utf8Encode } from '../relay/bytes';
import type { AssignmentRun, BotSpec, DailyRule } from '../relay/tools';
import type { Tone } from '../ui/StatePill';

const bytes = (text: string) => utf8Encode(text).length;

export function botFormProblem(form: BotSpec): string | null {
  if (!form.name.trim()) return t('native.bots.give_name');
  if (!form.cwd.trim()) return t('native.bots.choose_folder');
  return null;
}

export const RECENT_FOLDERS = 5;

export function recentFolders(sessions: (string | undefined)[], bots: string[]): string[] {
  const seen = new Set<string>();
  for (const folder of [...sessions, ...bots]) {
    const trimmed = (folder ?? '').trim();
    if (trimmed) seen.add(trimmed);
  }
  return [...seen].slice(0, RECENT_FOLDERS);
}


/** An assignment's or a reply's text: nonblank, at most 8,192 bytes, no NUL. */
export function textProblem(text: string): string | null {
  return text.trim() && bytes(text) <= 8192 && !text.includes('\0') ? null : t('bots.assignments.invalid');
}

export interface AssignmentStatus {
  label: string;
  tone: Tone;
  reason: string | null;
}

export function assignmentStatus(run: AssignmentRun | undefined, sessionState: string | undefined, runsOnline: boolean, local?: LocalRun): AssignmentStatus {
  const is = (key: TextKey, tone: Tone, reason: string | null): AssignmentStatus => ({ label: t(key), tone, reason });
  if (!runsOnline) return is('bots.state.queued', 'open', null);
  if (local?.kind === 'pending') return is('bots.state.starting', 'working', null);
  if (local?.kind === 'unconfirmed') return is('bots.state.unconfirmed', 'open', local.reason);
  if (!run) return is('bots.state.queued', 'open', null);
  const reason = run.reason ?? (run.sessionAvailable ? null : (run.unavailableReason ?? null));
  switch (run.state) {
    case 'queued':
      return is('bots.state.queued', 'open', reason);
    case 'notDelivered':
      return is('bots.state.not_delivered', 'error', reason);
    case 'unconfirmed':
      return is('bots.state.unconfirmed', 'open', reason);
  }
  if (!run.sessionAvailable) return is('bots.state.ended', 'offline', reason);
  if (sessionState === 'working') return is('bots.state.working', 'working', reason);
  if (sessionState === 'waiting') return is('bots.state.needs_you', 'need', reason);
  if (sessionState === 'error') return is('bots.state.failed', 'error', reason);
  return is('bots.state.idle', 'open', reason);
}

export type LocalRun = { kind: 'pending' } | { kind: 'unconfirmed'; reason: string | null };

/**
 * Whether a tap may start it: runs are offered and its confirmed run is queued, or not delivered
 * without a session.
 */
export function startable(run: AssignmentRun | undefined, runsOnline: boolean): boolean {
  if (!runsOnline || !run) return false;
  return run.state === 'queued' || (run.state === 'notDelivered' && !run.sessionId);
}

export const VISIBLE_ASSIGNMENTS = 8;

export function validTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

const DAY = (day: number) => t(`bots.daily.day.${day}` as TextKey);
/** Weekdays as the server numbers them (0 is Sunday), shown Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function dayName(day: number): string {
  return day >= 0 && day <= 6 && Number.isInteger(day) ? DAY(day) : '';
}

export function daysText(days: number[] | undefined): string {
  if (!days || days.length === 7) return t('bots.daily.every_day');
  const runs: number[][] = [];
  for (const day of WEEK.filter((d) => days.includes(d))) {
    const last = runs[runs.length - 1];
    if (last && WEEK.indexOf(day) === WEEK.indexOf(last[last.length - 1]) + 1) last.push(day);
    else runs.push([day]);
  }
  return runs.flatMap((run) => (run.length >= 3 ? [`${DAY(run[0])}–${DAY(run[run.length - 1])}`] : run.map((d) => DAY(d)))).join(', ');
}

export function dailySummary(rule: DailyRule | null): string {
  if (!rule) return t('bots.daily.off');
  if (!rule.time) return t('bots.daily.hint');
  return t('bots.daily.when', { days: daysText(rule.days), time: rule.time });
}

export function utcOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

export function scheduleToSend({ clocked, from, time, days }: { clocked: boolean; from: DailyRule | null; time: string; days: number[] }): { time?: string; days?: number[] } | null {
  if (!clocked) return {};
  if (!validTime(time) || days.length === 0) return null;
  if (from && !from.time && time === '00:00' && days.length === 7) return {};
  return { time, days: [...days].sort((a, b) => a - b) };
}

/** The time a schedule shows first: a new rule 09:00, one without a time 00:00. */
export function shownTime(rule: DailyRule | null): string {
  return rule ? (rule.time ?? '00:00') : '09:00';
}
