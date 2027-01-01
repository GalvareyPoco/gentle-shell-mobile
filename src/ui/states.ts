import { t as tNow, translatePlural, type Language, type Translate } from '../i18n';
import { colors } from '../theme';

export const WORK_STATES = ['working', 'needs', 'failed', 'done'] as const;

export type WorkState = (typeof WORK_STATES)[number];

const COLORS = { working: 'accent', needs: 'warning', failed: 'danger', done: 'success' } as const satisfies Record<WorkState, keyof typeof colors>;

const WORDS = {
  working: 'native.state.working',
  needs: 'native.state.needs',
  failed: 'native.state.failed',
  done: 'native.state.done',
} as const;

export const workColor = (state: WorkState): string => colors[COLORS[state]];

export const workWordIn = (language: Language, state: WorkState, count = 1): string => translatePlural(language, WORDS[state], count);

const titled = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

export const workTitleIn = (language: Language, state: WorkState): string => titled(workWordIn(language, state));

export const workWord = (t: Translate, state: WorkState): string => workWordIn(t.language, state);

export const stateTitle = (t: Translate, state: WorkState): string => workTitleIn(t.language, state);

export const workCount = (t: Translate, state: WorkState, count: number): string => `${count} ${workWordIn(t.language, state, count)}`;

export const failedWhy = (why: string): string => `${workWord(tNow, 'failed')}: ${why}`;

const HELPERS: Readonly<Record<string, WorkState>> = {
  running: 'working',
  done: 'done',
  finished: 'done',
  completed: 'done',
  succeeded: 'done',
  failed: 'failed',
  error: 'failed',
};

const STILL = { waiting: 'command_center.subagent.waiting', queued: 'bots.state.queued', stopped: 'command_center.subagent.stopped', cancelled: 'command_center.subagent.stopped', aborted: 'command_center.subagent.stopped' } as const;

export function helperColor(status: string): string {
  const state = HELPERS[status];
  if (state) return workColor(state);
  return status === 'waiting' || status === 'queued' ? colors.info : colors.muted;
}

export function helperWord(t: Translate, status: string): string {
  const state = HELPERS[status];
  if (state) return workWord(t, state);
  return status in STILL ? t(STILL[status as keyof typeof STILL]) : status;
}

export const stoppedWord = (t: Translate): string => helperWord(t, 'stopped');

export const stoppedTitle = (t: Translate): string => titled(stoppedWord(t));

export const stoppedColor = (): string => helperColor('stopped');
