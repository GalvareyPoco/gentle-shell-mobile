import type { TextKey, Translate } from '../i18n';
import { colors } from '../theme';
import type { Tells } from './beacon';
import type { Group } from './map/groups';
import type { CenterSession, CenterSessionState, Place } from './rules';

const STATE_WORDS = {
  needs: 'command_center.state.needs_you',
  failed: 'command_center.state.failed',
  working: 'command_center.state.working',
  finished: 'command_center.state.done',
  idle: 'command_center.state.idle',
  asleep: 'command_center.state.asleep',
  away: 'command_center.state.unreached',
} as const satisfies Record<CenterSessionState, TextKey>;

export const stateWord = (t: Translate, state: CenterSessionState): string => t(STATE_WORDS[state]);

export function countWords(t: Translate, state: CenterSessionState, count: number): string {
  return `${count} ${state === 'needs' && count !== 1 ? t('command_center.state.need_you') : stateWord(t, state)}`;
}

export function stateColor(state: CenterSessionState): string {
  switch (state) {
    case 'needs':
      return colors.warning;
    case 'failed':
      return colors.danger;
    case 'working':
      return colors.accent;
    case 'finished':
      return colors.success;
    default:
      return colors.muted;
  }
}

export function groupColor(group: Group): string {
  switch (group) {
    case 'needs':
      return colors.warning;
    case 'failed':
      return colors.danger;
    case 'working':
      return colors.accent;
    case 'review':
      return colors.success;
    default:
      return colors.faint;
  }
}

const GROUP_STATES = { failed: 'failed', working: 'working', review: 'finished', paused: 'idle' } as const satisfies Record<Exclude<Group, 'needs'>, CenterSessionState>;

export function tellsWords(t: Translate, { group, count }: Pick<Tells, 'group' | 'count'>): string {
  const name = t('command_center.name');
  if (!group) return name;
  if (group !== 'needs') return joined(name, countWords(t, GROUP_STATES[group], count));
  return joined(name, count === 1 ? t('command_center.needs_you.one') : t('command_center.needs_you.many', count));
}

export function fillEach(text: string, ...values: (string | number)[]): string {
  let next = 0;
  return text.replace(/\{\}/g, () => String(values[next++] ?? ''));
}

export const joined = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(' · ');

export const placeOf = (session: CenterSession, several: boolean): string => joined(several && session.machineName, session.folder);

export const newSessionIn = (t: Translate, place: Place, several: boolean): string => joined(t('command_center.new_session_in', place.name), several && place.machineName);
