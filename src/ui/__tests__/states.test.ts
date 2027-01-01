import { crewColor } from '../../center/CrewCards';
import { countWords, groupColor, stateColor, stateWord } from '../../center/words';
import { t } from '../../i18n';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { sessionStatus } from '../../inbox/grouping';
import { labelsFor } from '../../liveActivity/labels';
import type { MachineView } from '../../machines/fleet';
import { chipOf, countsTextOf, stateLineOf } from '../../notifications/live/model';
import { liveLabels } from '../../notifications/live/controller';
import { notificationOf } from '../../notifications/transitions';
import { sessionNotices } from '../../shell/notices';
import { markWord } from '../../shell/StateMark';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { colors, palette } from '../../theme';
import { contrast } from '../../theme/palette';
import { THEMES } from '../../theme/themes';
import { helperColor, helperWord, stateTitle, workColor, workCount, workWord, WORK_STATES } from '../states';

afterEach(() => {
  resetLanguageForTest();
  applyAppearance(DEFAULT_APPEARANCE);
});

const WORDS = {
  en: { working: 'working', needs: 'needs you', failed: 'failed', done: 'done' },
  es: { working: 'trabajando', needs: 'te necesita', failed: 'con error', done: 'terminó' },
} as const;

const seen = { machineId: 'm', sessionId: 's', state: '', title: 'Fix', machineName: 'mac' };
const machine = (state: string) =>
  ({ machine: { id: 'm', name: 'mac' }, state: 'connected', listed: true, sessions: [{ id: 's', title: 'Fix', state, error: 'why' }] }) as unknown as MachineView;

describe.each(['en', 'es'] as const)('one word per state, in %s', (language) => {
  const words = WORDS[language];
  beforeEach(() => setLanguageForTest(language));

  it('comes from one place, in lower case inside a line and with a capital at the start of one', () => {
    expect(WORK_STATES.map((state) => workWord(t, state))).toEqual(Object.values(words));
    expect(stateTitle(t, 'needs')).toBe(language === 'en' ? 'Needs you' : 'Te necesita');
  });

  it('is the Center’s, the marks’ of the sidebar and the tabs, and the bots’ and helpers’', () => {
    const lower = (text: string) => text.toLowerCase();
    expect([stateWord(t, 'working'), stateWord(t, 'needs'), stateWord(t, 'failed'), stateWord(t, 'finished')]).toEqual(Object.values(words));
    expect([markWord('working', t), markWord('needs', t), markWord('failed', t), markWord('finished', t)].map(lower)).toEqual(Object.values(words));
    expect(['running', 'failed', 'completed'].map((status) => helperWord(t, status))).toEqual([words.working, words.failed, words.done]);
  });

  it('is the notices’ and the session lists’', () => {
    expect(sessionNotices([machine('waiting')])[0].detail).toBe(words.needs);
    expect(sessionNotices([machine('error')])[0].detail).toBe(`${words.failed}: why`);
    const short = (state: string) => sessionStatus({ state }, null, 0, 0)?.short;
    expect([short('working'), short('waiting'), short('error')]).toEqual([words.working, words.needs, words.failed]);
  });

  it('is the notifications’, live or not', () => {
    const titles = WORK_STATES.map((state) => stateTitle(t, state));
    const states = ['working', 'needs', 'failed', 'done'] as const;
    expect(states.map((state) => chipOf(state, language))).toEqual(titles);
    expect(states.map(stateLineOf)).toEqual(titles);
    expect(liveLabels()).toMatchObject({ working: titles[0], needs: titles[1], needsLine: titles[1], failed: titles[2], failedLine: titles[2], done: titles[3], doneLine: titles[3] });
    expect(labelsFor(language)).toMatchObject({ working: titles[0], needsApproval: titles[1], needsInput: titles[1], failed: titles[2], done: titles[3] });
    expect((['needs-you', 'failed', 'finished'] as const).map((change) => notificationOf(seen, change).body)).toEqual(titles.slice(1).map((title) => `${title} · mac`));
  });
});

it('counts with the same words', () => {
  const count = (language: 'en' | 'es') => {
    setLanguageForTest(language);
    return [1, 2].flatMap((n) => WORK_STATES.map((state) => workCount(t, state, n)));
  };
  expect(count('en')).toEqual(['1 working', '1 needs you', '1 failed', '1 done', '2 working', '2 need you', '2 failed', '2 done']);
  expect(count('es')).toEqual(['1 trabajando', '1 te necesita', '1 con error', '1 terminó', '2 trabajando', '2 te necesitan', '2 con error', '2 terminaron']);
  expect(countWords(t, 'finished', 2)).toBe('2 terminaron');
  expect(countsTextOf({ needs: 2, working: 1, failed: 2, done: 1 }, 'es')).toBe('2 te necesitan · 1 trabajando · 2 con error · 1 terminó');
  expect(liveLabels()).toMatchObject({ summaryNeedsOne: '1 te necesita', summaryNeedsMany: '{count} te necesitan', summaryWorking: '{count} trabajando', summaryFailed: '{count} con error', summaryDoneOne: '1 terminó', summaryDoneMany: '{count} terminaron' });
});

it.each(THEMES.map((theme) => theme.name))('one colour per state, the theme’s and one that can be seen: %s', (theme) => {
  applyAppearance({ ...DEFAULT_APPEARANCE, theme });
  expect(WORK_STATES.map(workColor)).toEqual([colors.accent, colors.warning, colors.danger, colors.success]);
  for (const state of WORK_STATES) expect(contrast(workColor(state), palette.popover)).toBeGreaterThanOrEqual(3);
  const same = [
    [workColor('working'), stateColor('working'), groupColor('working'), crewColor('running'), helperColor('running')],
    [workColor('needs'), stateColor('needs'), groupColor('needs')],
    [workColor('failed'), stateColor('failed'), groupColor('failed'), crewColor('failed'), helperColor('failed')],
    [workColor('done'), stateColor('finished'), groupColor('review'), crewColor('finished'), helperColor('completed')],
  ];
  for (const drawn of same) expect(new Set(drawn).size).toBe(1);
});
