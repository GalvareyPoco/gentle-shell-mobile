import { applyDraft, draftRouting, draftWith, EMPTY_DRAFT, ORCHESTRATOR, THINKING_LEVELS, type Draft, type Route } from '../document';
import {
  agentJobs,
  clampLevel,
  fastState,
  groupProfiles,
  inUse,
  jobRoute,
  libraryListWidth,
  libraryRows,
  matchingProfiles,
  revealFolds,
  rowLevels,
  setFast,
  setModel,
  setThinking,
  sharedModel,
  sharedThinking,
  startsFolded,
  switchRows,
  thinkingLevels,
  type Folds,
  type LibraryRow,
  type NamedRouting,
  type Routing,
} from '../library';

const route = (model = '', thinking = '', tier = ''): Route => ({ model: model || null, thinking: thinking || null, tier: tier || null });
const profiles = (...names: string[]): NamedRouting[] => names.map((name) => [name, {}]);
const numbered = (word: string, count: number, from = 0) => Array.from({ length: count }, (_, i) => `${word}${i + from}`);
const NO_FOLDS: Folds = new Map();

const text = (all: readonly NamedRouting[], rows: readonly LibraryRow[]) =>
  rows.map((row) => {
    if (row.kind === 'in-use') return '# in use';
    if (row.kind === 'profile') return all[row.index][0];
    return `# ${row.word ?? 'others'} ${row.count} ${!row.folds ? '=' : row.open ? '+' : '-'}`;
  });

describe('search (core profiles.rs `matching_profiles`)', () => {
  const work: NamedRouting[] = [
    ['claude-work', { [ORCHESTRATOR]: route('bridge/claude-opus-5-6', 'high', 'fast'), explore: route('zai/glm-5.3', 'low', 'fast') }],
    ['astra', { [ORCHESTRATOR]: route('openai/gpt-6.3-astra', 'xhigh', 'fast') }],
    ['empty', {}],
  ];

  it.each([
    ['glm', [0]],
    ['GPT-6.3', [1]],
    ['high', [0, 1]],
    ['low  work OPUS', [0]],
    ['opus astra', []],
    ['fast', []],
    ['explore', []],
  ])('every word, in the name, a model or an effort: %s', (query, expected) => {
    expect(matchingProfiles(work, query)).toEqual(expected);
  });

  it.each([
    ['', [0, 1, 2, 3]],
    ['  ', [0, 1, 2, 3]],
    ['WORK', [0, 3]],
    ['e', [1, 2, 3]],
    ['missing', []],
  ])('by name, ignoring case, in the list’s order: "%s"', (query, expected) => {
    expect(matchingProfiles(profiles('Work', 'openai', 'Review', 'DEEP-work'), query)).toEqual(expected);
  });
});

describe('groups (core library.rs `group_profiles`)', () => {
  it('share a first word ignoring case, and the rest go last', () => {
    const names = ['solo', 'Claude', 'claude-opus', 'open_ai', 'team.a', 'TEAM/b', 'open source', 'claude2', 'x', 'claude.fable'];
    expect(groupProfiles(names).map((g) => [g.word, g.profiles.map((i) => names[i])])).toEqual([
      ['claude', ['Claude', 'claude-opus', 'claude.fable']],
      ['open', ['open_ai', 'open source']],
      ['team', ['team.a', 'TEAM/b']],
      [null, ['solo', 'claude2', 'x']],
    ]);
  });

  it.each([
    ['fewer than ten', numbered('team-', 9)],
    ['ten that share no word', numbered('p', 10)],
  ])('%s are one plain list that never folds', (_what, names) => {
    const groups = groupProfiles(names);
    expect(groups).toEqual([{ word: null, profiles: names.map((_, i) => i), folds: false }]);
    expect(startsFolded(groups[0])).toBe(false);
  });

  it('of more than eight start folded', () => {
    const groups = groupProfiles([...numbered('small-', 8), ...numbered('big-', 9), ...numbered('p', 9)]);
    expect(groups.map((g) => [g.word, startsFolded(g)])).toEqual([['small', false], ['big', true], [null, true]]);
  });
});

describe('the list (core library.rs `in_use`, `library_rows`, `switch_rows`)', () => {
  it.each([
    [['c', 'a', 'b'], ['c', 'a', 'b']],
    [['a', 'a', 'a'], ['a']],
    [['gone', null, 'b'], ['b']],
    [[null, null, null], []],
  ])('in use is the session’s, the default and the repository’s, each once: %j', ([session, active, repo], expected) => {
    expect(inUse(['a', 'b', 'c'], session, active, repo)).toEqual(expected);
  });

  const all = profiles('claude', 'claude-a', 'claude-b', ...numbered('bench-', 9, 1), 'solo');
  const used = ['claude-a', 'bench-1'];

  it('has the ones in use first and not again in their groups', () => {
    expect(text(all, libraryRows(all, '', used, NO_FOLDS))).toEqual(['# in use', 'claude-a', 'bench-1', '# claude 2 +', 'claude', 'claude-b', '# bench 8 -', '# others 1 +', 'solo']);
  });

  it('folds as the person chose over how a group starts', () => {
    const folds: Folds = new Map<string | null, boolean>([['claude', true], [null, true]]);
    expect(text(all, libraryRows(all, '', used, folds))).toEqual(['# in use', 'claude-a', 'bench-1', '# claude 2 -', '# bench 8 -', '# others 1 -']);
  });

  it('shows every match while searching, in use or folded', () => {
    const folds: Folds = new Map<string | null, boolean>([['claude', true]]);
    expect(text(all, libraryRows(all, '1', used, folds))).toEqual(['# bench 1 +', 'bench-1']);
    expect(text(all, libraryRows(all, 'claude', used, folds))).toEqual(['# claude 3 +', 'claude', 'claude-a', 'claude-b']);
    expect(libraryRows(all, 'missing', used, folds)).toEqual([]);
  });

  it.each([
    [['a', 'b'], ['# in use', 'a', 'b']],
    [['a'], ['# in use', 'a', '# others 1 =', 'b']],
    [[], ['# others 2 =', 'a', 'b']],
  ])('a short list has no empty group: in use %j', (names, expected) => {
    const short = profiles('a', 'b');
    expect(text(short, libraryRows(short, '', names, NO_FOLDS))).toEqual(expected);
  });

  it('the quick switch has the ones in use first and every group open', () => {
    const list = profiles(...numbered('bench-', 9, 1), 'claude', 'claude-a');
    const names = (query: string) => switchRows(list, query, ['claude-a', 'bench-2']).flatMap((row) => (row.kind === 'profile' ? [list[row.index][0]] : []));
    expect(names('')).toEqual(['claude-a', 'bench-2', 'bench-1', 'bench-3', 'bench-4', 'bench-5', 'bench-6', 'bench-7', 'bench-8', 'bench-9', 'claude']);
    expect(names('claude')).toEqual(['claude', 'claude-a']);
    expect(names('missing')).toEqual([]);
  });

  it('opens the folded group of a profile that has to show, and only that one (app library.rs `reveal_selected`)', () => {
    const names = [...numbered('bench-', 9), ...numbered('team-', 9)];
    expect([...revealFolds(names, [], NO_FOLDS, 'team-3')]).toEqual([['team', false]]);
    expect(revealFolds(names, ['team-3'], NO_FOLDS, 'team-3')).toBe(NO_FOLDS);
    expect(revealFolds(names, [], NO_FOLDS, 'gone')).toBe(NO_FOLDS);
  });

  it.each([
    [1240, 320],
    [1000, 270],
    [800, 240],
    [799, null],
  ])('at %d wide, beside the editor or taking turns with it', (width, expected) => {
    expect(libraryListWidth(width)).toBe(expected);
  });
});

const OPUS = 'bridge/claude-opus-5-6';
const ASTRA = 'openai/gpt-6.3-astra';
const LOCAL = 'local/plain';
const levels = (model: string | null) => (model === LOCAL ? ['off'] : null);
const offers = (model: string) => model.startsWith('openai/');

describe('jobs (core jobs.rs)', () => {
  it('gather their agents, and the rest go into other', () => {
    const names = ['review-refuter', 'review-validator', 'jd-judge-a', 'jd-judge-b', 'jd-fix-agent', 'gentle-ai-explore', 'gentle-ai-verify', 'gentle-ai-worker', 'my-agent', 'review-readability', 'review-reliability', 'review-resilience', 'review-risk', 'review-spelling'];
    expect(agentJobs(names)).toEqual([
      { job: 'orchestrator', agents: [ORCHESTRATOR] },
      { job: 'explore', agents: ['gentle-ai-explore'] },
      { job: 'build', agents: ['gentle-ai-worker', 'jd-fix-agent'] },
      { job: 'verify', agents: ['gentle-ai-verify'] },
      { job: 'review', agents: ['review-risk', 'review-reliability', 'review-resilience', 'review-readability', 'review-refuter', 'review-validator'] },
      { job: 'judges', agents: ['jd-judge-a', 'jd-judge-b'] },
      { job: 'other', agents: ['my-agent', 'review-spelling'] },
    ]);
  });

  it('with no agent known here are left out', () => {
    expect(agentJobs(['gentle-ai-worker']).map((j) => j.job)).toEqual(['orchestrator', 'build']);
  });

  it('all agents share a value or read mixed', () => {
    const all = [ORCHESTRATOR, 'a', 'b'];
    const draft: Routing = { [ORCHESTRATOR]: route(OPUS, 'high'), a: route(OPUS, 'high'), b: route(OPUS, 'low') };
    expect(sharedModel(draft, all)).toEqual({ same: OPUS });
    expect(sharedThinking(draft, all)).toBe('mixed');
    const other = { ...draft, [ORCHESTRATOR]: route(ASTRA, 'high') };
    expect(sharedModel(other, all)).toBe('mixed');
    expect(sharedModel(other, ['a', 'gone'])).toBe('mixed');
    expect(sharedModel({}, all)).toEqual({ same: null });
    expect(sharedThinking({ a: route('', 'high'), b: route('', 'high') }, all)).toEqual({ same: 'high' });
  });

  it.each([
    ['alike, no tier being the standard one', { a: route(OPUS, 'high'), b: route(OPUS, 'high', 'standard'), c: route(OPUS, 'high') }, route(OPUS, 'high'), 0],
    ['one apart', { a: route(ASTRA, 'high'), b: route(OPUS, 'high'), c: route(OPUS, 'high') }, route(OPUS, 'high'), 1],
    ['a tie: the first agent’s, effort and Fast counting too', { a: route(ASTRA, 'high', 'fast'), b: route(ASTRA, 'high'), c: route(ASTRA, 'low', 'fast') }, route(ASTRA, 'high', 'fast'), 2],
  ])('a job shows what most of its agents have and how many differ: %s', (_what, draft, entry, differ) => {
    expect(jobRoute(draft, ['a', 'b', 'c'])).toEqual({ entry, differ });
  });

  it('a model for all keeps the efforts it supports and clears Fast', () => {
    const all = [ORCHESTRATOR, 'a', 'b', 'new'];
    const draft: Routing = { [ORCHESTRATOR]: route(ASTRA, 'high', 'fast'), a: route(OPUS, 'low'), b: route(), 'not-here': route(ASTRA, 'low', 'fast') };
    const opus = setModel(draft, all, OPUS, levels);
    expect(opus).toEqual({ [ORCHESTRATOR]: route(OPUS, 'high'), a: route(OPUS, 'low'), b: route(OPUS), 'not-here': route(ASTRA, 'low', 'fast'), new: route(OPUS) });
    const local = setModel(opus, all, LOCAL, levels);
    expect([local[ORCHESTRATOR], local.b]).toEqual([route(LOCAL, 'off'), route(LOCAL)]);
    expect(setModel({ a: route(ASTRA, 'high', 'fast') }, ['a'], ASTRA, levels)).toEqual({ a: route(ASTRA, 'high', 'fast') });
  });

  it('inheriting for all leaves the orchestrator untouched', () => {
    const draft: Routing = { [ORCHESTRATOR]: route(OPUS, 'high'), a: route(ASTRA, 'high', 'fast'), b: route(ASTRA, '', 'fast') };
    expect(setModel(draft, [ORCHESTRATOR, 'a', 'b'], null, levels)).toEqual({ a: route('', 'high'), b: route() });
  });

  it('an effort for all keeps each model', () => {
    const all = [ORCHESTRATOR, 'a', 'b'];
    const draft = setThinking({ [ORCHESTRATOR]: route(ASTRA, 'low', 'fast'), a: route(LOCAL) }, all, 'max', levels);
    expect(draft).toEqual({ [ORCHESTRATOR]: route(ASTRA, 'max', 'fast'), a: route(LOCAL, 'off'), b: route('', 'max') });
    expect(setThinking({}, [ORCHESTRATOR], 'low', levels)).toEqual({});
    const inherited = setThinking(draft, all, null, levels);
    expect([inherited.a, inherited.b]).toEqual([route(LOCAL), route()]);
  });

  it('Fast for all sets only the routes that offer it', () => {
    const all = [ORCHESTRATOR, 'a', 'b'];
    const stored: Routing = { [ORCHESTRATOR]: route(ASTRA, 'high'), a: route(OPUS, 'high'), b: route(ASTRA, 'low', 'fast') };
    expect(fastState(stored, all, offers)).toBe(false);
    const on = setFast(stored, stored, all, true, offers);
    expect(fastState(on, all, offers)).toBe(true);
    expect([on.a, on[ORCHESTRATOR]]).toEqual([stored.a, route(ASTRA, 'high', 'fast')]);
    const off = setFast(on, stored, all, false, offers);
    expect([off[ORCHESTRATOR], off.b]).toEqual([stored[ORCHESTRATOR], route(ASTRA, 'low', 'standard')]);
    expect(fastState(on, ['a', 'gone'], offers)).toBeNull();
  });

  it('an agent named like an inherited key has no route of its own', () => {
    expect(jobRoute({}, ['constructor', 'toString'])).toEqual({ entry: route(), differ: 0 });
  });
});

describe('efforts (core routing.rs `thinking_levels`, `clamp_level`; app cells.rs `row_levels`)', () => {
  it.each([
    [{ reasoning: false }, ['off']],
    [{ reasoning: true }, ['off', 'minimal', 'low', 'medium', 'high']],
    [{ reasoning: true, thinkingLevelMap: { xhigh: null, max: null } }, ['off', 'minimal', 'low', 'medium', 'high']],
    [{ reasoning: true, thinkingLevelMap: { off: null, xhigh: 'xhigh' } }, ['minimal', 'low', 'medium', 'high', 'xhigh']],
    [{ reasoning: true, thinkingLevelMap: { minimal: null, low: 'low', max: 'max' } }, ['off', 'low', 'medium', 'high', 'max']],
    [{ reasoning: true, thinkingLevelMap: { xhigh: 'high', max: 'max' } }, [...THINKING_LEVELS]],
  ])('a model takes the ones its map leaves: %j', (model, expected) => {
    expect(thinkingLevels(model)).toEqual(expected);
  });

  it.each([
    ['off', ['low', 'high'], 'low'],
    ['low', ['low', 'high'], 'low'],
    ['medium', ['low', 'high'], 'high'],
    ['xhigh', ['low', 'high'], 'high'],
    ['max', ['low', 'high'], 'high'],
    ['xhigh', ['high', 'max'], 'max'],
    ['max', ['off'], 'off'],
  ])('%s over %j goes to the next one up, else down', (level, supported, expected) => {
    expect(clampLevel(level, supported)).toBe(expected);
  });

  it('a row offers the ones some agent of it can take', () => {
    expect(rowLevels({ a: route(LOCAL) }, ['a'], levels)).toEqual(['off']);
    expect(rowLevels({ a: route(LOCAL) }, ['a', 'b'], levels)).toEqual([...THINKING_LEVELS]);
    expect(rowLevels({}, [ORCHESTRATOR], levels)).toEqual([]);
  });
});

describe('a job’s edit in the document', () => {
  const doc = {
    kind: 'gentle-pi.agent_model_profiles',
    version: 1,
    note: 7,
    profiles: { work: { [ORCHESTRATOR]: OPUS, 'jd-judge-a': { model: ASTRA, effort: 'low', tier: 'fast', budget: 3 }, 'jd-judge-b': { model: OPUS, thinking: 'high' } } },
  };
  const judges = ['jd-judge-a', 'jd-judge-b'];
  const pick = (draft: Draft, keys: string[], change: (routing: Routing, keys: string[]) => Routing) => {
    const now = draftRouting(doc, 'work', draft);
    return draftWith(draft, now, change(now, keys), keys);
  };

  it.each<[string, (routing: Routing, keys: string[]) => Routing]>([
    ['model', (r, keys) => setModel(r, keys, LOCAL, levels)],
    ['no model', (r, keys) => setModel(r, keys, null, levels)],
    ['effort', (r, keys) => setThinking(r, keys, 'max', levels)],
    ['Fast', (r, keys) => setFast(r, r, keys, false, offers)],
  ])('writes the same as editing its agents one by one: %s', (_what, change) => {
    const together = applyDraft(doc, 'work', pick(EMPTY_DRAFT, judges, change));
    const apart = applyDraft(doc, 'work', judges.reduce((draft, key) => pick(draft, [key], change), EMPTY_DRAFT));
    expect(JSON.stringify(together)).toBe(JSON.stringify(apart));
    expect(together).not.toEqual(doc);
    expect(((together.profiles as typeof doc.profiles).work['jd-judge-a']).budget).toBe(3);
  });

  it('keeps only the fields it changed as edits, so what changes elsewhere meanwhile stays', () => {
    const draft = pick(EMPTY_DRAFT, ['jd-judge-b'], (r, keys) => setModel(r, keys, ASTRA, levels));
    expect(draft.routes).toEqual({ 'jd-judge-b': { model: ASTRA } });
  });
});
