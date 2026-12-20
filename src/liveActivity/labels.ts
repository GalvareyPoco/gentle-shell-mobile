import { getLanguage, translate, type Language, type TextKey } from '../i18n';
import type { LiveLabels, LiveState } from '../../modules/gentle-live-activity';

const STATE_KEY: Record<LiveState, TextKey> = {
  working: 'native.live.state.working',
  needsApproval: 'native.live.state.needs_approval',
  needsInput: 'native.live.state.needs_input',
  done: 'native.live.state.done',
  failed: 'native.live.state.failed',
};

const DETAIL_KEY: Record<LiveState, TextKey> = {
  working: 'native.live.detail.working',
  needsApproval: 'native.live.detail.needs_approval',
  needsInput: 'native.live.detail.needs_input',
  done: 'native.live.detail.done',
  failed: 'native.live.detail.failed',
};

export function detailOf(state: LiveState, language: Language = getLanguage()): string {
  return translate(language, DETAIL_KEY[state]);
}

export { summaryTitleOf } from '../notifications/live/model';

export function labelsFor(language: Language = getLanguage()): LiveLabels {
  const raw = (key: TextKey) => translate(language, key);
  return {
    working: raw(STATE_KEY.working),
    needsApproval: raw(STATE_KEY.needsApproval),
    needsInput: raw(STATE_KEY.needsInput),
    done: raw(STATE_KEY.done),
    failed: raw(STATE_KEY.failed),
    stale: raw('native.live.stale'),
    open: raw('native.live.open'),
    tasks: raw('native.live.tasks'),
    spoken: raw('native.live.spoken'),
    spokenTasks: raw('native.live.spoken_tasks'),
  };
}
