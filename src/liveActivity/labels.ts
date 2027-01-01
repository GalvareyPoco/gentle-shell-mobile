import { getLanguage, translate, type Language, type TextKey } from '../i18n';
import { workTitleIn, type WorkState } from '../ui/states';
import type { LiveLabels, LiveState } from '../../modules/gentle-live-activity';

const WORK: Record<LiveState, WorkState> = {
  working: 'working',
  needsApproval: 'needs',
  needsInput: 'needs',
  done: 'done',
  failed: 'failed',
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
  const title = (state: LiveState) => workTitleIn(language, WORK[state]);
  return {
    working: title('working'),
    needsApproval: title('needsApproval'),
    needsInput: title('needsInput'),
    done: title('done'),
    failed: title('failed'),
    stale: raw('native.live.stale'),
    open: raw('native.live.open'),
    tasks: raw('native.live.tasks'),
    spoken: raw('native.live.spoken'),
    spokenTasks: raw('native.live.spoken_tasks'),
  };
}
