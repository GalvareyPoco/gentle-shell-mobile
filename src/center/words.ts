import type { TextKey, Translate } from '../i18n';
import { colors } from '../theme';
import { workColor, workCount, workWord, type WorkState } from '../ui/states';
import type { Group } from './map/groups';
import type { CenterSession, CenterSessionState, Place } from './rules';

type Still = 'idle' | 'asleep' | 'away';

const WORK = { needs: 'needs', failed: 'failed', working: 'working', finished: 'done' } as const satisfies Record<Exclude<CenterSessionState, Still>, WorkState>;

const STILL_WORDS = {
  idle: 'command_center.state.idle',
  asleep: 'command_center.state.asleep',
  away: 'command_center.state.unreached',
} as const satisfies Record<Still, TextKey>;

const atWork = (state: CenterSessionState): state is keyof typeof WORK => state in WORK;

export const stateWord = (t: Translate, state: CenterSessionState): string => (atWork(state) ? workWord(t, WORK[state]) : t(STILL_WORDS[state]));

export function countWords(t: Translate, state: CenterSessionState, count: number): string {
  return atWork(state) ? workCount(t, WORK[state], count) : `${count} ${stateWord(t, state)}`;
}

export const stateColor = (state: CenterSessionState): string => (atWork(state) ? workColor(WORK[state]) : colors.muted);

export const groupWork = (group: Group): WorkState | null => (group === 'paused' ? null : group === 'review' ? 'done' : group);

export function groupColor(group: Group): string {
  const state = groupWork(group);
  return state ? workColor(state) : colors.faint;
}

export function fillEach(text: string, ...values: (string | number)[]): string {
  let next = 0;
  return text.replace(/\{\}/g, () => String(values[next++] ?? ''));
}

export const joined = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(' · ');

export const placeOf = (session: CenterSession, several: boolean): string => joined(several && session.machineName, session.folder);

export const newSessionIn = (t: Translate, place: Place, several: boolean): string => joined(t('command_center.new_session_in', place.name), several && place.machineName);
