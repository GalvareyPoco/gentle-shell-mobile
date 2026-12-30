import { WRITE_LIVE_LIMIT_MS, WriteCancel } from '../../controls/desktopLink';
import type { Clock } from '../../relay/clock';
import { openDesktop, type DesktopOptions, type Rec, type Sent } from '../../testing/profiles/editor';
import { pump } from '../../testing/relayHarness';
import { ProfilesWork, type Operation, type ProfilesState, type Question } from '../profilesWork';

const WAIT = 'Wait: another change is still under way, so this one was not made.';
const reads = (store: string) => (r: Sent) => r.method === 'get_config' && r.params.store === store;
const writesOf = (store: string) => (r: Sent) => r.method === 'set_config' && r.params.store === store;
const applies = (r: Sent) => r.method === 'apply_profile';

async function openWork(options: DesktopOptions & { selected?: string } = {}) {
  const desktop = await openDesktop(options);
  const drawn: ProfilesState[] = [];
  const questions: (Question | null)[] = [];
  const shown: boolean[] = [];
  const cancel = new WriteCancel();
  const work = new ProfilesWork(desktop.link, { draw: (state) => drawn.push(state), ask: (question) => questions.push(question), show: (editor) => shown.push(editor) }, () => cancel);
  const open = (machine = 'Workstation') => work.open({ machine, session: true });
  const opening = open();
  await pump();
  if (options.selected) work.leave({ kind: 'switch', name: options.selected });
  const run = async (...operations: Operation[]) => {
    const running = operations.map((operation) => work.run(operation));
    await pump();
    return running;
  };
  const effort = (thinking: string) => work.edit((draft) => ({ ...draft, routes: { ...draft.routes, orchestrator: { thinking } } }));
  const said = () => work.state.status?.text;
  const stored = (name: string) => ((desktop.fake.profiles.profiles as Rec)[name] as Rec | undefined)?.orchestrator as Rec | undefined;
  const writtenStores = () => desktop.writes().map((w) => w.params.store ?? w.method);
  return { ...desktop, work, open, opening, run, effort, said, stored, writtenStores, drawn, questions, shown, cancel };
}

type Env = Awaited<ReturnType<typeof openWork>>;
type Desktop = Awaited<ReturnType<typeof openDesktop>>;

const setStatus = (env: Env, status: string) => (env.link.conversation as unknown as { update(patch: object): void }).update({ status });

describe('opening', () => {
  it('chooses the default, writes nothing, and is ready once the stores and the binding were read', async () => {
    const env = await openWork();
    expect(await env.opening.ready).toBe(true);
    expect(env.work.state).toMatchObject({ selected: 'balanced', unsaved: 0, busy: false, stale: false, binding: { kind: 'follow', profile: 'balanced' } });
    expect(env.drawn.at(-1)).toBe(env.work.state);
    expect(env.writes()).toEqual([]);
  });

  it('left before the profiles arrive: they are not taken, and nothing more is read', async () => {
    const env = await openWork({ holding: reads('profiles') });
    env.opening.stop();
    await env.release();
    expect(await env.opening.ready).toBe(false);
    expect(env.work.state.stores.profiles).toBeNull();
    expect(env.requests()).toHaveLength(1);
  });

  it('opened again while the first reading is under way: the late answer of the first is not taken over the second', async () => {
    const env = await openWork({ holding: reads('profiles') });
    env.opening.stop();
    const again = env.open('Laptop');
    await env.release();
    expect(await Promise.all([env.opening.ready, again.ready])).toEqual([false, true]);
    expect(env.readsOf('pins')).toBe(1);
    expect(env.work.state.selected).toBe('balanced');
  });
});

describe('opened again with a lost answer pending', () => {
  it('nothing is written until it is read again; then the rename that landed is followed, once', async () => {
    const env = await openWork({ selected: 'fast' });
    env.fake.configAnswer = { surprise: true };
    env.fake.readFailures.profiles = { code: 'config_unavailable', message: 'disk asleep' };
    await env.run({ kind: 'rename', name: 'faster' });
    await env.open().ready;
    expect(env.work.state).toMatchObject({ stale: true, busy: false });
    env.effort('high');
    await env.run({ kind: 'save' });
    expect(env.writtenStores()).toEqual(['profiles']);
    await env.run({ kind: 'reread' });
    expect(env.writtenStores()).toEqual(['profiles', 'profile_fallbacks']);
    expect(env.said()).toMatch(/shows that the change was made\. Profile "fast" renamed to "faster"/);
  });
});

describe('two operations asked at once', () => {
  it('the second is not made and says so; the first one ends as it would', async () => {
    const env = await openWork({ selected: 'fast' });
    env.hold(applies);
    const running = await env.run({ kind: 'use', mode: 'session' }, { kind: 'pin' });
    expect(env.said()).toBe(WAIT);
    expect(env.work.state.busy).toBe(true);
    await env.release();
    await Promise.all(running);
    expect(env.writtenStores()).toEqual(['apply_profile']);
    expect(env.said()).toBe('The orchestrator follows “fast” in this session.');
    expect(env.work.state.busy).toBe(false);
  });

  it('Save twice: one document, and an edit is dropped only once it is written', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.hold(writesOf('profiles'));
    await env.run({ kind: 'save' }, { kind: 'save' });
    expect(env.work.state.unsaved).toBe(1);
    await env.release();
    expect(env.writtenStores()).toEqual(['profiles']);
    expect(env.stored('fast')).toMatchObject({ thinking: 'high' });
    expect(env.work.state).toMatchObject({ unsaved: 0, status: { text: 'Saved "fast".', tone: 'good' } });
  });

  it('two that save the same edits first: only one of them goes on', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    await env.run({ kind: 'use', mode: 'session' }, { kind: 'pin' });
    expect(env.writtenStores()).toEqual(['profiles', 'apply_profile']);
    expect(env.fake.pins.local).toBeNull();
  });

  it('Rename with its follow-ups under way: another change waits, and the three stores are written once', async () => {
    const env = await openWork({ selected: 'fast', prepare: (fake) => (fake.pins = { local: 'fast', repo: null }) });
    env.hold(writesOf('profile_fallbacks'));
    await env.run({ kind: 'rename', name: 'faster' });
    await env.run({ kind: 'new', name: 'night' });
    expect(env.said()).toBe(WAIT);
    await env.release();
    expect(env.writtenStores()).toEqual(['profiles', 'profile_fallbacks', 'pins']);
    expect(env.said()).toBe('Profile "fast" renamed to "faster". Updated the clone pin.');
    expect(env.work.state.selected).toBe('faster');
  });
});

describe('an operation whose drawing fails', () => {
  it.each([
    ['as it begins', 0],
    ['as it ends', 1],
  ])('%s: the next one is made', async (_when, draws) => {
    const env = await openWork({ selected: 'fast' });
    const push = env.drawn.push.bind(env.drawn);
    let left = draws;
    jest.spyOn(env.drawn, 'push').mockImplementation((state) => {
      if (state.busy === (draws === 0) && left-- === 0) throw new Error('no screen');
      return push(state);
    });
    left = 0;
    await expect(env.work.run({ kind: 'rename', name: 'balanced' })).rejects.toThrow('no screen');
    await env.run({ kind: 'new', name: 'night' });
    expect(env.writtenStores()).toEqual(['profiles']);
    expect(env.work.state).toMatchObject({ busy: false, selected: 'night' });
  });
});

describe('one operation at a time, its rereads and follow-ups included', () => {
  const PINNED = { selected: 'fast', prepare: (fake: Desktop['fake']) => void (fake.pins = { local: 'fast', repo: null }) };
  const HELD: [string, Operation, (r: Sent) => boolean, ((env: Env) => void)?][] = [
    ['the pins read after a write', { kind: 'rename', name: 'faster' }, reads('pins')],
    ['the store read after a lost answer', { kind: 'rename', name: 'faster' }, reads('profiles'), (env) => void (env.fake.configAnswer = { surprise: true })],
    ['the store read after a conflict', { kind: 'rename', name: 'faster' }, reads('profiles'), (env) => env.fake.externalEdit('profiles')],
    ['the binding read after an apply', { kind: 'use', mode: 'session' }, (r) => r.method === 'get_profile_binding'],
    ['the binding read after a clear', { kind: 'clear' }, (r) => r.method === 'get_profile_binding'],
  ];

  it.each(HELD.map(([what, first, held, before]) => [what, { first, held, before }] as const))('during %s: busy, and another change is not made', async (_what, { first, held, before }) => {
    const env = await openWork(PINNED);
    before?.(env);
    env.hold(held);
    await env.run(first);
    const sent = env.requests().length;
    expect(env.work.state.busy).toBe(true);
    for (const other of [{ kind: 'clear' }, { kind: 'new', name: 'night' }, { kind: 'pin' }, { kind: 'use', mode: 'session' }] as Operation[]) {
      env.work.say('', 'info');
      await env.run(other);
      expect(env.said()).toBe(WAIT);
    }
    expect(env.requests()).toHaveLength(sent);
    await env.release();
    expect(env.work.state.busy).toBe(false);
    expect(env.said()).not.toBe(WAIT);
    await env.run({ kind: 'new', name: 'night' });
    expect(env.stored('night')).toBeUndefined();
    expect(env.said()).toBe('Profile "night" created.');
  });

  it('between a Save and what comes after it: another change is not made', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.hold(reads('pins'));
    await env.run({ kind: 'pin' });
    await env.run({ kind: 'clear' });
    expect(env.said()).toBe(WAIT);
    await env.release();
    expect(env.writtenStores()).toEqual(['profiles', 'pins']);
  });

  it.each<[Operation, string]>([
    [{ kind: 'delete', name: 'fast' }, 'Deleted "fast", but the profile fallbacks were not updated: Wait: the profile_fallbacks store is being read again. Nothing was written. They still list'],
    [{ kind: 'rename', name: 'faster' }, 'Profile "fast" renamed to "faster". The profile fallbacks were not updated: Wait: the profile_fallbacks store is being read again. Nothing was written. They still list'],
  ])('a follow-up the guard stops says its reason with one period: %j', async (operation, text) => {
    const env = await openWork({ selected: 'fast' });
    env.hold(reads('profile_fallbacks'));
    env.open();
    await pump();
    env.work.leave({ kind: 'switch', name: 'fast' });
    await env.run(operation);
    expect(env.said()).toContain(text);
    expect(env.said()).not.toContain('..');
    await env.release();
  });
});

describe('the Save went and what comes after it fails', () => {
  const FAILS: [string, Operation, (env: Env) => void, string][] = [
    ['the pins changed as they were written', { kind: 'pin' }, (env) => env.fake.externalEdit('pins'), 'Saved "fast". The pins store was not written: the repository pins changed in Gentle Shell since Profiles read them.'],
    ['Gentle Shell is applying a profile', { kind: 'pin' }, (env) => void (env.fake.storeFailures.pins = { code: 'profile_apply_busy', message: 'busy' }), 'Saved "fast". The pins store was not written: Gentle Shell is applying a profile right now.'],
    ['Gentle Shell does not apply it', { kind: 'use', mode: 'session' }, (env) => void (env.fake.notApplied = { profile: 'fast', notes: [] }), 'Saved "fast". Gentle Shell did not apply "fast".'],
  ];

  it.each(FAILS)('%s', async (_what, operation, fail, text) => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    const isPin = operation.kind === 'pin';
    env.hold(isPin ? writesOf('pins') : applies);
    await env.run(operation);
    fail(env);
    await env.release();
    expect(env.said()).toBe(text);
    expect(env.work.state.unsaved).toBe(0);
  });

  it('the pin’s answer is lost: its outcome is unknown, and no edit is said to be waiting', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.hold(writesOf('pins'));
    await env.run({ kind: 'pin' });
    env.fake.configAnswer = { surprise: true };
    await env.release();
    expect(env.said()).toMatch(/^Saved "fast"\. The outcome of writing the pins store is unknown: .+[^.]\. Profiles is reading it again before allowing another change\.$/);
  });

  it('refused only after Gentle Shell’s question was answered', async () => {
    const env = await openWork({ selected: 'deep' });
    env.effort('low');
    await env.run({ kind: 'use', mode: 'session' });
    env.fake.applyFailure = { code: 'failed', message: 'no model' };
    await env.run(env.questions.at(-1) as Operation);
    expect(env.said()).toBe('Saved "deep". "deep" was not applied: no model');
  });

  it('with nothing to save, only what failed is said', async () => {
    const env = await openWork({ selected: 'fast' });
    env.fake.applyFailure = { code: 'failed', message: 'no model' };
    await env.run({ kind: 'use', mode: 'session' });
    expect(env.said()).toBe('"fast" was not applied: no model');
  });

  it('an Export that fails later does not speak of that Save', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    await env.run({ kind: 'save' });
    env.fake.setRaw('profiles', JSON.stringify({ ...env.fake.profiles, teamNotes: { id: 0 } }).replace('"id":0', '"id":12345678901234567890'));
    await env.open().ready;
    env.work.leave({ kind: 'switch', name: 'fast' });
    await env.run({ kind: 'export' });
    expect(env.said()).toMatch(/not exported/i);
    expect(env.said()).not.toMatch(/Saved/);
  });

  it('one that fails later, by itself, does not speak of that Save', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    await env.run({ kind: 'use', mode: 'session' });
    env.fake.applyFailure = { code: 'failed', message: 'no model' };
    await env.run({ kind: 'use', mode: 'session' });
    expect(env.said()).toBe('"fast" was not applied: no model');
  });
});

describe('a reread that arrives late', () => {
  it('a write asked meanwhile is not sent, since it would go with an old revision; then it goes with the one read', async () => {
    const env = await openWork({ selected: 'fast' });
    env.fake.externalEdit('profiles');
    env.hold(reads('profiles'));
    await env.run({ kind: 'duplicate', name: '' });
    await env.run({ kind: 'new', name: 'night' });
    expect(env.said()).toBe(WAIT);
    expect(env.writes()).toHaveLength(1);
    await env.release();
    await env.run({ kind: 'new', name: 'night' });
    expect(env.writes().map((w) => w.params.expectedRevision)).toEqual(['w-profiles-global-1', 'w-profiles-global-2']);
    expect((env.fake.profiles.profiles as Rec).night).toEqual({});
  });

  it('after a conflict: what was edited while it was read stays, counted against what came', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.fake.externalEdit('profiles', () => ((env.fake.profiles.profiles as Rec).fast = { orchestrator: { model: 'openai/gpt-5', thinking: 'high' } }));
    env.hold(reads('profiles'));
    await env.run({ kind: 'save' });
    env.work.edit((draft) => ({ ...draft, controlled: true }));
    expect(env.work.state.unsaved).toBe(2);
    await env.release();
    expect(env.work.state.unsaved).toBe(1);
    await env.run({ kind: 'save' });
    expect(env.fake.profiles.workflow).toMatchObject({ fast: { orchestratorMode: 'organic', controlledEngineering: true } });
    expect(env.stored('fast')).toEqual({ model: 'openai/gpt-5', thinking: 'high' });
  });

  it('after an unknown outcome: the edits stay until it says whether they were written', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.fake.configAnswer = { surprise: true };
    env.hold(reads('profiles'));
    await env.run({ kind: 'save' });
    expect(env.work.state).toMatchObject({ unsaved: 1, busy: true, stale: true });
    await env.release();
    expect(env.work.state).toMatchObject({ unsaved: 0, busy: false, stale: false, selected: 'fast' });
    expect(env.writtenStores()).toEqual(['profiles']);
  });

  it('without the chosen profile: it is no longer chosen, and its edits go with it', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.fake.externalEdit('profiles', () => delete (env.fake.profiles.profiles as Rec).fast);
    await env.run({ kind: 'save' });
    expect(env.work.state).toMatchObject({ selected: null, unsaved: 0, notice: expect.stringMatching(/^"fast" is no longer in/) });
    await env.run({ kind: 'save' });
    expect(env.writtenStores()).toEqual(['profiles']);
  });
});

describe('leaving', () => {
  const away = () => {
    const go = jest.fn();
    return { go, to: { kind: 'away', what: 'screen', go } as const };
  };

  it('with nothing unsaved it does not ask, and who asked goes by itself', async () => {
    const env = await openWork();
    const { go, to } = away();
    expect(env.work.leave(to)).toBe(false);
    expect(go).not.toHaveBeenCalled();
    expect(env.questions).toEqual([]);
  });

  it('while the edits are being written it still asks; once they are, it does not', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.hold(writesOf('profiles'));
    await env.run({ kind: 'save' });
    const { to } = away();
    expect(env.work.leave(to)).toBe(true);
    expect(env.questions).toEqual([{ kind: 'unsaved', leave: to }]);
    await env.release();
    expect(env.work.leave(to)).toBe(false);
  });

  it('Save and continue while they are being written: does not leave nor write twice, and says so', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.hold(writesOf('profiles'));
    await env.run({ kind: 'save' });
    const { go, to } = away();
    env.work.leave(to, 'save');
    await pump();
    expect(env.said()).toBe(WAIT);
    await env.release();
    expect(go).not.toHaveBeenCalled();
    expect(env.writtenStores()).toEqual(['profiles']);
  });

  it('Save and continue leaves only once the edits are written, and stays if they are refused', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    const { go, to } = away();
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    env.work.leave(to, 'save');
    await pump();
    expect(go).not.toHaveBeenCalled();
    expect(env.work.state).toMatchObject({ unsaved: 1, status: { text: 'Not saved: disk full', tone: 'bad' } });
    env.hold(writesOf('profiles'));
    env.work.leave(to, 'save');
    await pump();
    expect(go).not.toHaveBeenCalled();
    await env.release();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('Discard while they are being written leaves at once; what was sent lands once', async () => {
    const env = await openWork({ selected: 'fast' });
    env.effort('high');
    env.hold(writesOf('profiles'));
    await env.run({ kind: 'save' });
    const { go, to } = away();
    env.work.leave(to, 'drop');
    expect(go).toHaveBeenCalledTimes(1);
    env.opening.stop();
    await env.release();
    expect(env.writtenStores()).toEqual(['profiles']);
    expect(env.stored('fast')).toMatchObject({ thinking: 'high' });
  });

  it('a write still waiting for the session when the screen closes is never sent', async () => {
    const clock: Clock = { now: () => 0, setTimeout: (_fn, ms) => expect(ms).toBe(WRITE_LIVE_LIMIT_MS), clearTimeout: () => undefined };
    const env = await openWork({ selected: 'fast', clock });
    env.effort('high');
    setStatus(env, 'reconnecting');
    const [running] = await env.run({ kind: 'save' });
    env.cancel.cancel();
    setStatus(env, 'live');
    await running;
    expect(env.writes()).toEqual([]);
    expect(env.work.state.unsaved).toBe(1);
  });
});

describe('questions', () => {
  it('an operation that asks writes nothing until its question is run', async () => {
    const env = await openWork({ selected: 'fast' });
    await env.run({ kind: 'askDelete' });
    expect(env.questions).toEqual([{ kind: 'delete', name: 'fast' }]);
    expect(env.writes()).toEqual([]);
    await env.run({ kind: 'delete', name: 'fast' });
    expect(env.writtenStores()).toEqual(['profiles', 'profile_fallbacks']);
    expect(env.shown.at(-1)).toBe(false);
  });

  it('Publish answered after the pins changed asks again with what they say now', async () => {
    const env = await openWork({ selected: 'fast' });
    await env.run({ kind: 'askPublish', folder: '/shop' });
    const asked = env.questions[0] as Extract<Question, { kind: 'publish' }>;
    env.effort('high');
    env.fake.externalEdit('pins', () => (env.fake.pins.repo = 'fast'));
    await env.run(asked);
    expect(env.writtenStores()).toEqual(['profiles']);
    expect(env.questions[1]).toEqual({ ...asked, declare: false, revision: 'w-pins-repo-2', saveFirst: 0 });
  });
});
