import { act, fireEvent, screen } from '@testing-library/react-native';

import type { FakeDesktop } from '../../relay/fakeControls';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import {
  button,
  editEffort,
  exportOf,
  isOff,
  NIGHT,
  openEditor,
  operation,
  OPERATIONS,
  press,
  pressIn,
  run,
  runWhile,
  typeIn,
  type Editor,
  type Rec,
  type Sent,
} from '../../testing/profiles/editor';
import { pump } from '../../testing/relayHarness';

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const balanced = {
  orchestrator: { model: 'claude-sonnet-4-5', thinking: 'medium' },
  scout: { model: 'claude-haiku-4-5' },
  'future-agent': { model: 'openai/gpt-5', thinking: 'high', budget: { tokens: 5000 } },
};
const deep = { orchestrator: { model: 'claude-opus-4-1', thinking: 'high' } };
const fast = { orchestrator: { model: 'claude-haiku-4-5', thinking: 'low', tier: 'fast' } };
const fastHigh = { orchestrator: { model: 'claude-haiku-4-5', thinking: 'high', tier: 'fast' } };
const documentOf = (profiles: Rec, extra: Rec = {}) => ({
  kind: 'gentle-pi.agent_model_profiles',
  version: 1,
  active: 'balanced',
  profiles,
  workflow: { deep: { orchestratorMode: 'full-delegation' } },
  teamNotes: { owner: 'platform', since: 3 },
  ...extra,
});
const fallbacksOf = (profiles: Rec) => ({ kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles });
const FAST_CHAINS = { orchestrator: ['anthropic/claude-sonnet-4-5'] };
const DEEP_CHAINS = { orchestrator: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5'] };

const setConfig = (store: string, data: Rec, revision: string): Sent => ({ method: 'set_config', params: { store, data, expectedRevision: revision } });
const setProfiles = (profiles: Rec, n = 1) => setConfig('profiles', documentOf(profiles), `w-profiles-global-${n}`);
const setFallbacks = (profiles: Rec, n = 1) => setConfig('profile_fallbacks', fallbacksOf(profiles), `w-profile_fallbacks-global-${n}`);
const setPin = (source: 'local' | 'repo', profile: string | null, n = 1) => setConfig('pins', { source, profile }, `w-pins-${source}-${n}`);
const applied = (mode: 'session' | 'default'): Sent => ({ method: 'apply_profile', params: { profile: 'fast', mode } });
const cleared: Sent = { method: 'clear_profile_binding', params: {} };

const expectWrites = (env: Editor, expected: Sent[]) => {
  expect(env.writes()).toEqual(expected);
  expect(env.writes().map((w) => JSON.stringify(w.params.data))).toEqual(expected.map((w) => JSON.stringify(w.params.data)));
};
const said = (text: string | RegExp) => expect(screen.getByText(text)).toBeTruthy();
const expectSelected = (name: string) => expect(button(new RegExp(`^${name}(,|$)`)).props.accessibilityState).toMatchObject({ selected: true });
const serverOf = (fake: FakeDesktop) => JSON.stringify([fake.profiles, fake.fallbacks, fake.pins, [...fake.bindings]]);

const FIRST_WRITE: Record<string, Sent> = {
  New: setProfiles({ balanced, deep, fast, night: {} }),
  Duplicate: setProfiles({ balanced, deep, fast, faster: fast }),
  Rename: setProfiles({ balanced, deep, faster: fast }),
  Delete: setProfiles({ balanced, deep }),
  Import: setProfiles({ balanced, deep, fast, night: NIGHT }),
  'Use in this repo': setPin('local', 'fast'),
  'Publish to repo': setPin('repo', 'fast'),
  'Make default': applied('default'),
  'Use in this session': applied('session'),
  'Clear session binding': cleared,
};
const STORE_OPERATIONS = OPERATIONS.filter((o) => o.store).map((o) => [o.name, o.store!] as const);

describe('each operation that writes, done', () => {
  const DECLARED = 'Declared "fast" for this worktree in .pi/gentle-ai/profile.json. Subagent launches resolve it; commit the file to share the routing. A clone pin takes precedence over it.';
  const PINNED = 'Pinned "fast" for this clone. Subagent launches here resolve it; the orchestrator and other repositories keep their global routing.';
  const FOLLOWS = 'The orchestrator follows “fast” in this session.';
  it.each<[string, Sent[], string[], string, string]>([
    ['New', [], ['set_config profiles', 'get_config pins'], 'Profile "night" created.', 'night'],
    ['Duplicate', [], ['set_config profiles', 'get_config pins'], 'Profile "faster" duplicated from "fast".', 'faster'],
    ['Rename', [setFallbacks({ deep: DEEP_CHAINS, faster: FAST_CHAINS })], ['set_config profiles', 'get_config pins', 'set_config profile_fallbacks'], 'Profile "fast" renamed to "faster".', 'faster'],
    ['Delete', [setFallbacks({ deep: DEEP_CHAINS })], ['set_config profiles', 'get_config pins', 'set_config profile_fallbacks'], 'Deleted "fast".', 'balanced'],
    ['Import', [], ['set_config profiles', 'get_config pins'], 'Imported "night" (1 route).', 'night'],
    ['Use in this repo', [], ['set_config pins'], PINNED, 'fast'],
    ['Publish to repo', [], ['set_config pins'], DECLARED, 'fast'],
    ['Make default', [], ['apply_profile', 'get_config profiles', 'get_config pins', 'get_profile_binding'], FOLLOWS, 'fast'],
    ['Use in this session', [], ['apply_profile', 'get_profile_binding'], FOLLOWS, 'fast'],
    ['Clear session binding', [], ['clear_profile_binding', 'get_profile_binding'], 'This session had no profile binding to clear.', 'fast'],
  ])('%s: what it sends, in which order, what it says and what stays chosen', async (name, followUps, order, text, chosen) => {
    const env = await openEditor({ selected: 'fast' });
    await run(operation(name));
    expectWrites(env, [FIRST_WRITE[name], ...followUps]);
    expect(env.since()).toEqual(order);
    said(text);
    expectSelected(chosen);
    expect(isOff('New profile')).toBe(false);
  });

  it('two in a row: the second goes with the revision the first one left', async () => {
    const env = await openEditor({ selected: 'fast' });
    await run(operation('New'));
    await press('fast');
    await run(operation('Delete'));
    expectWrites(env, [FIRST_WRITE.New, setProfiles({ balanced, deep, night: {} }, 2), setFallbacks({ deep: DEEP_CHAINS })]);
  });
});

describe('each store write that is refused', () => {
  it.each(STORE_OPERATIONS)('%s, the %s store changed elsewhere: one request, nothing overwritten, the store read again, the choice kept', async (name, store) => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.externalEdit(store);
    const before = serverOf(env.fake);
    await run(operation(name));
    expectWrites(env, [FIRST_WRITE[name]]);
    expect(env.since()).toEqual([`set_config ${store}`, `get_config ${store}`]);
    expect(serverOf(env.fake)).toBe(before);
    said(`Not saved: the ${store} store changed in Gentle Shell since Profiles read it. Nothing was overwritten; the latest is being read now, and your unsaved edits stay so you can review them and save again.`);
    expectSelected('fast');
  });

  it.each(STORE_OPERATIONS)('%s, tried again after the %s store changed: it goes with the new revision', async (name, store) => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.externalEdit(store);
    await run(operation(name));
    await run(operation(name));
    const again = env.writes()[1];
    expect(again.params.data).toEqual(FIRST_WRITE[name].params.data);
    expect(again.params.expectedRevision).toBe(String(FIRST_WRITE[name].params.expectedRevision).replace(/1$/, '2'));
    expect(screen.queryByText(/^Not saved/)).toBeNull();
  });

  it.each(STORE_OPERATIONS)('%s, Gentle Shell fails to write the %s store: one request, the reason, nothing changed, nothing read again', async (name, store) => {
    const env = await openEditor({ selected: 'fast' });
    const before = serverOf(env.fake);
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await run(operation(name));
    expectWrites(env, [FIRST_WRITE[name]]);
    expect(env.since()).toEqual([`set_config ${store}`]);
    expect(serverOf(env.fake)).toBe(before);
    said('Not saved: disk full');
    expectSelected('fast');
    expect(isOff('New profile')).toBe(false);
  });

  it.each(STORE_OPERATIONS)('%s while Gentle Shell applies a profile: says which store (%s) was not written', async (name, store) => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.configFailure = { code: 'profile_apply_busy', message: 'busy' };
    await run(operation(name));
    expectWrites(env, [FIRST_WRITE[name]]);
    said(`Not saved: Gentle Shell is applying a profile right now, so the ${store} store was not written. Your unsaved edits stay; save again once the apply finishes.`);
  });
});

const UNKNOWN = (store: string) =>
  new RegExp(`^The outcome is unknown: .+\\. Gentle Shell may or may not have written the ${store} store\\. Profiles is reading it again before allowing another change; your unsaved edits stay\\.$`);

describe('each store write whose outcome is unknown', () => {
  it.each(STORE_OPERATIONS.filter(([name]) => name !== 'Rename' && name !== 'Delete'))('%s: said so, the %s store read again, nothing sent twice, no follow-up, and changes are allowed again', async (name, store) => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.configAnswer = { surprise: true };
    await run(operation(name));
    expectWrites(env, [FIRST_WRITE[name]]);
    expect(env.since()).toEqual([`set_config ${store}`, `get_config ${store}`]);
    said(UNKNOWN(store));
    expect(isOff('New profile')).toBe(false);
  });

  it.each<[string, string, Rec]>([
    ['Rename', 'faster', { deep: DEEP_CHAINS, faster: FAST_CHAINS }],
    ['Delete', 'balanced', { deep: DEEP_CHAINS }],
  ])('%s that did land: %s is chosen, as when it is answered, and its fallbacks are followed', async (name, chosen, chains) => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.configAnswer = { surprise: true };
    await run(operation(name));
    expect(screen.queryByText(/^"fast" is no longer in Gentle Shell’s profiles store/)).toBeNull();
    expectWrites(env, [FIRST_WRITE[name], setFallbacks(chains)]);
    expect(env.fake.fallbacks).toEqual(fallbacksOf(chains));
    expectSelected(chosen);
  });

  it('Rename with unsaved edits that did land: the edits stay, on the new name', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.configAnswer = { surprise: true };
    await run(operation('Rename'));
    said(/the change was made\. Profile "fast" renamed to "faster"\.$/);
    said('1 unsaved');
    expectSelected('faster');
    expect(button('Effort for orchestrator: high')).toBeTruthy();
  });

  it.each(['New', 'Duplicate', 'Import'])('%s that did land: the new profile is listed, the old one stays chosen', async (name) => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.configAnswer = { surprise: true };
    await run(operation(name));
    expect(button(name === 'Duplicate' ? 'faster' : 'night')).toBeTruthy();
    expectSelected('fast');
  });
});

describe('Read again, after a store could not be read back', () => {
  const lost = async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.configAnswer = { surprise: true };
    env.fake.readFailures.profiles = { code: 'config_unavailable', message: 'disk asleep' };
    await press('Save');
    said('The profiles store could not be read again: disk asleep. Nothing can be changed here until it is; use Read again.');
    for (const op of OPERATIONS) expect(isOff(op.button)).toBe(true);
    expect(isOff('Save')).toBe(true);
    return env;
  };

  it('reads it, keeps no edit that is already there, and lets changes go with the new revision', async () => {
    const env = await lost();
    const reads = env.readsOf('profiles');
    await press('Read again');
    expect(env.readsOf('profiles')).toBe(reads + 1);
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect(screen.queryByText('1 unsaved')).toBeNull();
    await run(operation('New'));
    expectWrites(env, [setProfiles({ balanced, deep, fast: fastHigh }), setProfiles({ balanced, deep, fast: fastHigh, night: {} }, 2)]);
  });

  it('failing again keeps everything off and says the new reason', async () => {
    const env = await lost();
    env.fake.readFailures.profiles = { code: 'config_unavailable', message: 'still asleep' };
    await press('Read again');
    said('The profiles store could not be read again: still asleep. Nothing can be changed here until it is; use Read again.');
    expect(isOff('New profile')).toBe(true);
    expect(env.writes()).toHaveLength(1);
  });
});

describe('a second write while the first is under way', () => {
  it.each(OPERATIONS.map((o) => [o.name] as const))('%s: nothing of it is sent, and the first one ends as it would', async (name) => {
    const env = await openEditor({ selected: 'fast' });
    env.hold((r) => r.method === 'clear_profile_binding' || r.method === 'apply_profile');
    await runWhile('Use in this session', operation(name));
    expect(env.writes()).toEqual([applied('session')]);
    await env.release();
    expect(env.writes()).toEqual([applied('session')]);
    said('The orchestrator follows “fast” in this session.');
    expectSelected('fast');
  });

  it('Save, then Save, Use in this session and Make default at once: one document, the edits gone once', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.hold((r) => r.method === 'set_config');
    const found = ['Save', 'Save', 'Use in this session', 'Make default'].map(button);
    await act(async () => found.forEach((element) => fireEvent.press(element)));
    await pump();
    said('1 unsaved');
    await env.release();
    expectWrites(env, [setProfiles({ balanced, deep, fast: fastHigh })]);
    said('Saved "fast".');
    expect(screen.queryByText('1 unsaved')).toBeNull();
  });

  it('everything that writes is off until the first one ends', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.hold((r) => r.method === 'set_config');
    await press('Use in this repo (this clone only)');
    for (const op of OPERATIONS) expect(isOff(op.button)).toBe(true);
    await env.release();
    expect(isOff('New profile')).toBe(false);
  });
});

describe('Save: the document written', () => {
  it('who writes code and Controlled Engineering are edits of the same draft, written under workflow', async () => {
    const env = await openEditor({ selected: 'fast' });
    const choose = async (name: string) => {
      await act(async () => fireEvent.press(screen.getByRole('radio', { name })));
      await pump();
    };
    await choose('Full delegation');
    await choose('On');
    said('2 unsaved');
    expect(env.writes()).toEqual([]);
    await press('Save');
    const both = { deep: { orchestratorMode: 'full-delegation' }, fast: { orchestratorMode: 'full-delegation', controlledEngineering: true } };
    await choose('Off');
    await press('Save');
    const one = { deep: { orchestratorMode: 'full-delegation' }, fast: { orchestratorMode: 'full-delegation' } };
    await choose('Organic');
    await press('Save');
    const profiles = { balanced, deep, fast };
    expectWrites(env, [
      setConfig('profiles', documentOf(profiles, { workflow: both }), 'w-profiles-global-1'),
      setConfig('profiles', documentOf(profiles, { workflow: one }), 'w-profiles-global-2'),
      setConfig('profiles', documentOf(profiles), 'w-profiles-global-3'),
    ]);
    said('Saved "fast".');
  });

  it('a workflow edit that is refused stays in the draft', async () => {
    const env = await openEditor({ selected: 'fast' });
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Full delegation' })));
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await press('Save');
    said('Not saved: disk full');
    said('1 unsaved');
    expect(screen.getByRole('radio', { name: 'Full delegation' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('after a conflict the kept edit is saved over what the other one wrote', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.externalEdit('profiles', () => ((env.fake.profiles.profiles as Rec).fast = { orchestrator: { model: 'openai/gpt-5', thinking: 'low' } }));
    await press('Save');
    await press('Save');
    expectWrites(env, [
      setProfiles({ balanced, deep, fast: fastHigh }),
      setProfiles({ balanced, deep, fast: { orchestrator: { model: 'openai/gpt-5', thinking: 'high' } } }, 2),
    ]);
    expect(screen.queryByText('1 unsaved')).toBeNull();
  });
});

const SAVED_FAST = setProfiles({ balanced, deep, fast: fastHigh });

describe('unsaved edits: saved first, then the operation', () => {
  it.each<[string, string[]]>([
    ['Use in this repo', ['set_config profiles', 'get_config pins', 'set_config pins']],
    ['Publish to repo', ['set_config profiles', 'get_config pins', 'set_config pins']],
    ['Make default', ['set_config profiles', 'get_config pins', 'apply_profile', 'get_config profiles', 'get_config pins', 'get_profile_binding']],
    ['Use in this session', ['set_config profiles', 'get_config pins', 'apply_profile', 'get_profile_binding']],
  ])('%s', async (name, order) => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    await run(operation(name));
    expectWrites(env, [SAVED_FAST, FIRST_WRITE[name]]);
    expect(env.since()).toEqual(order);
    expect(screen.queryByText('1 unsaved')).toBeNull();
  });

  it.each(['Use in this repo', 'Publish to repo', 'Make default', 'Use in this session'])('%s: a Save that is refused stops there, the edits kept', async (name) => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.externalEdit('profiles');
    await run(operation(name));
    expectWrites(env, [SAVED_FAST]);
    said(/^Not saved: the profiles store changed in Gentle Shell/);
    said('1 unsaved');
  });

  it.each<[string, (fake: FakeDesktop) => void, string]>([
    ['Use in this repo', (fake) => (fake.storeFailures.pins = { code: 'write_failed', message: 'git is busy' }), 'Saved "fast". The pins store was not written: git is busy.'],
    ['Publish to repo', (fake) => (fake.storeFailures.pins = { code: 'write_failed', message: 'git is busy' }), 'Saved "fast". The pins store was not written: git is busy.'],
    ['Make default', (fake) => (fake.applyFailure = { code: 'failed', message: 'no model' }), 'Saved "fast". "fast" was not applied: no model'],
    ['Use in this session', (fake) => (fake.applyFailure = { code: 'failed', message: 'no model' }), 'Saved "fast". "fast" was not applied: no model'],
  ])('%s refused after its Save went: the edits are saved, and it says so and what failed', async (name, prepare, text) => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    prepare(env.fake);
    await run(operation(name));
    expectWrites(env, [SAVED_FAST, FIRST_WRITE[name]]);
    said(text);
    expect(screen.queryByText('1 unsaved')).toBeNull();
  });

  it.each(['Import a profile…', 'Export this profile…'])('%s: a Save that is refused opens nothing, the edits kept', async (label) => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await press(label);
    expect(screen.queryByLabelText(`${label} sheet`)).toBeNull();
    expectWrites(env, [SAVED_FAST]);
    said('Not saved: disk full');
    said('1 unsaved');
  });

  it('switching: Save and continue refused stays on the profile with its edits', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await press('deep');
    await pressIn('"fast" has 1 unsaved edit(s)', 'Save and continue');
    expectWrites(env, [SAVED_FAST]);
    expectSelected('fast');
    said('1 unsaved');
    said('Not saved: disk full');
  });
});

describe('Rename and Delete with unsaved edits', () => {
  it('Rename keeps them on the new name, and the next Save writes them there', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    await run(operation('Rename'));
    said('1 unsaved');
    await press('Save');
    expectWrites(env, [FIRST_WRITE.Rename, setFallbacks({ deep: DEEP_CHAINS, faster: FAST_CHAINS }), setProfiles({ balanced, deep, faster: fastHigh }, 2)]);
    said('Saved "faster".');
  });

  it('Rename that is refused keeps them on the old name', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.externalEdit('profiles');
    await run(operation('Rename'));
    expectWrites(env, [FIRST_WRITE.Rename]);
    expectSelected('fast');
    said('1 unsaved');
  });

  it('Delete drops them with the profile, and writes none of them', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    await run(operation('Delete'));
    expectWrites(env, [FIRST_WRITE.Delete, setFallbacks({ deep: DEEP_CHAINS })]);
    expectSelected('balanced');
    expect(screen.queryByText('1 unsaved')).toBeNull();
  });

  it('Delete that is refused keeps the profile and its edits', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await run(operation('Delete'));
    expectWrites(env, [FIRST_WRITE.Delete]);
    expectSelected('fast');
    said('1 unsaved');
  });
});

describe('a follow-up write that fails after the first one went', () => {
  const beforeWriting = async (env: Editor, store: string, op: string, change: () => void) => {
    env.hold((r) => r.method === 'set_config' && r.params.store === store);
    await run(operation(op));
    change();
    await env.release();
  };
  const localPin = { prepare: (fake: FakeDesktop) => (fake.pins = { local: 'fast', repo: null }), selected: 'fast' };
  const unpinnedFast = { selected: 'fast' };

  it('Rename, the fallbacks changed elsewhere: they are read again and left alone', async () => {
    const env = await openEditor(unpinnedFast);
    env.fake.externalEdit('profile_fallbacks');
    await run(operation('Rename'));
    expectWrites(env, [FIRST_WRITE.Rename, setFallbacks({ deep: DEEP_CHAINS, faster: FAST_CHAINS })]);
    expect(env.since()).toEqual(['set_config profiles', 'get_config pins', 'set_config profile_fallbacks', 'get_config profile_fallbacks']);
    expect(env.fake.fallbacks).toEqual(fallbacksOf({ fast: FAST_CHAINS, deep: DEEP_CHAINS }));
    said('Profile "fast" renamed to "faster". The profile fallbacks were not updated: the profile fallbacks store changed in Gentle Shell since Profiles read it. They still list chains for "fast"; move them to "faster" with /gentle:profiles on Workstation.');
    expectSelected('faster');
  });

  it('Rename, the fallbacks refused: the clone pin still follows, and both are said', async () => {
    const env = await openEditor(localPin);
    env.fake.storeFailures.profile_fallbacks = { code: 'write_failed', message: 'disk full' };
    await run(operation('Rename'));
    expect(env.since()).toEqual(['set_config profiles', 'get_config pins', 'set_config profile_fallbacks', 'set_config pins']);
    expect(env.fake.pins).toEqual({ local: 'faster', repo: null });
    said('Profile "fast" renamed to "faster". The profile fallbacks were not updated: disk full. They still list chains for "fast"; move them to "faster" with /gentle:profiles on Workstation. Updated the clone pin.');
  });

  it('Rename, the pins changed elsewhere: they are read again and the pin left alone', async () => {
    const env = await openEditor(localPin);
    await beforeWriting(env, 'pins', 'Rename', () => env.fake.externalEdit('pins'));
    expectWrites(env, [FIRST_WRITE.Rename, setFallbacks({ deep: DEEP_CHAINS, faster: FAST_CHAINS }), setPin('local', 'faster')]);
    expect(env.fake.pins).toEqual({ local: 'fast', repo: null });
    expect(env.since().at(-1)).toBe('get_config pins');
    said(/^Profile "fast" renamed to "faster"\. The clone pin was not updated: .+\. It still names "fast"; select "faster" and use Use in this repo\.$/);
  });

  it('Rename, the outcome of the pin unknown: said so and read again', async () => {
    const env = await openEditor(localPin);
    await beforeWriting(env, 'pins', 'Rename', () => (env.fake.configAnswer = { surprise: true }));
    expect(env.since().slice(-2)).toEqual(['set_config pins', 'get_config pins']);
    said(/^Profile "fast" renamed to "faster"\. The outcome of updating the clone pin is unknown: .+; Profiles is reading the pins again\. If it still names "fast", select "faster" and use Use in this repo\.$/);
  });

  it('Rename with the fallbacks unreadable: the profile is renamed and it says they were left', async () => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => (fake.readFailures.profile_fallbacks = { code: 'config_unavailable', message: 'busy' }) });
    await run(operation('Rename'));
    expectWrites(env, [FIRST_WRITE.Rename]);
    said('Profile "fast" renamed to "faster". The profile fallbacks could not be read, so any chains for "fast" are still listed under that name; check them with /gentle:profiles on Workstation.');
  });

  it('Delete, the fallbacks changed elsewhere: the profile is gone, they are read again and left alone', async () => {
    const env = await openEditor(unpinnedFast);
    env.fake.externalEdit('profile_fallbacks');
    await run(operation('Delete'));
    expectWrites(env, [FIRST_WRITE.Delete, setFallbacks({ deep: DEEP_CHAINS })]);
    expect(env.since().at(-1)).toBe('get_config profile_fallbacks');
    said('Deleted "fast", but the profile fallbacks were not updated: the profile fallbacks store changed in Gentle Shell since Profiles read it. They still list chains for "fast"; remove them with /gentle:profiles on Workstation.');
    expectSelected('balanced');
  });

  it('Delete, the outcome of the fallbacks unknown: said so and read again', async () => {
    const env = await openEditor(unpinnedFast);
    await beforeWriting(env, 'profile_fallbacks', 'Delete', () => (env.fake.configAnswer = { surprise: true }));
    expect(env.since().slice(-2)).toEqual(['set_config profile_fallbacks', 'get_config profile_fallbacks']);
    said(/^Deleted "fast"\. The outcome of updating the profile fallbacks is unknown: .+; Profiles is reading them again\. If they still list chains for "fast", remove them with \/gentle:profiles on Workstation\.$/);
  });

  it('the pins that can’t be read after a profile write turn the pin actions off and stop nothing else', async () => {
    const env = await openEditor(unpinnedFast);
    env.fake.readFailures.pins = { code: 'config_unavailable', message: 'git is busy' };
    await run(operation('New'));
    said('Profile "night" created.');
    said(/^The repository pins could not be read: git is busy\./);
    expect(isOff('Use in this repo (this clone only)')).toBe(true);
    expect(isOff('New profile')).toBe(false);
  });
});

describe('names', () => {
  it.each([
    ['', 'fast-copy'],
    ['   ', 'fast-copy'],
    ['  faster ', 'faster'],
  ])('Duplicate as %j writes, chooses and names %s', async (typed, name) => {
    const env = await openEditor({ selected: 'fast' });
    await press('Duplicate');
    await typeIn('Duplicate as (empty = fast-copy)', typed);
    await pressIn('Duplicate', 'OK');
    expectWrites(env, [setProfiles({ balanced, deep, fast, [name]: fast })]);
    expectSelected(name);
    said(`Profile "${name}" duplicated from "fast".`);
  });

  it('Duplicate left blank with that copy already there: refused, nothing sent', async () => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => ((fake.profiles.profiles as Rec)['fast-copy'] = {}) });
    await press('Duplicate');
    await pressIn('Duplicate', 'OK');
    said('Profile already exists: fast-copy.');
    expect(env.writes()).toEqual([]);
  });

  it.each([
    ['fast', 'Profile already exists: fast.'],
    ['  ', 'No profile created: no name entered.'],
  ])('New as %j: refused, nothing sent, the choice kept', async (typed, text) => {
    const env = await openEditor({ selected: 'fast' });
    await press('New profile');
    await typeIn('New empty profile', typed);
    await pressIn('New profile', 'OK');
    said(text);
    expect(env.writes()).toEqual([]);
    expectSelected('fast');
  });

  it('New and Rename take the spaces around a name off', async () => {
    const env = await openEditor({ selected: 'fast' });
    await press('New profile');
    await typeIn('New empty profile', ' night ');
    await pressIn('New profile', 'OK');
    await press('Rename');
    await typeIn('Rename "night" to', ' dawn ');
    await pressIn('Rename', 'OK');
    expectWrites(env, [FIRST_WRITE.New, setProfiles({ balanced, deep, fast, dawn: {} }, 2)]);
    expectSelected('dawn');
  });
});

describe('Rename and Delete before their other stores were read', () => {
  it.each([
    ['Rename', 'pins', 'Rename waits until the repository pins can be read: the clone pin follows a renamed profile, and Profiles can’t tell whether it names "fast".'],
    ['Rename', 'profile_fallbacks', 'Rename waits until the profile fallbacks have been read; try again in a moment.'],
    ['Delete', 'pins', 'Delete waits until the repository pins can be read: a pinned profile can’t be deleted, and Profiles can’t tell whether "fast" is.'],
    ['Delete', 'profile_fallbacks', 'Delete waits until the profile fallbacks have been read; try again in a moment.'],
  ])('%s with %s still being read: waits, sending nothing; then it goes', async (name, store, text) => {
    const env = await openEditor({ selected: 'fast', holding: (r) => r.method === 'get_config' && r.params.store === store });
    if (name === 'Rename') await run(operation('Rename'));
    else await press('Delete');
    said(text);
    expect(screen.queryByText('Delete profile?')).toBeNull();
    expect(env.writes()).toEqual([]);
    await env.release();
    await run(operation(name));
    expect(env.writes()[0]).toEqual(FIRST_WRITE[name]);
  });

  it.each(['local', 'repo'])('Delete of a profile a %s pin names is refused', async (layer) => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => (fake.pins = { local: null, repo: null, [layer]: 'fast' }) });
    await press('Delete');
    said(/^Profile "?fast"? is pinned/);
    expect(screen.queryByText('Delete profile?')).toBeNull();
    expect(env.writes()).toEqual([]);
  });
});

describe('the pins', () => {
  it('Stop using in this repo takes the clone pin off', async () => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => (fake.pins = { local: 'fast', repo: 'fast' }) });
    await press('Stop using in this repo');
    expectWrites(env, [setPin('local', null)]);
    expect(env.fake.pins).toEqual({ local: null, repo: 'fast' });
    said('Removed the clone pin. This clone falls back to the repository declaration, then to the global routing.');
  });

  it('Unpublish takes the declaration off', async () => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => (fake.pins = { local: null, repo: 'fast' }) });
    await press('Unpublish from repo');
    await pressIn('Unpublish "fast" from repo?', 'Unpublish from repo');
    expectWrites(env, [setPin('repo', null)]);
    said('Removed the repository declaration (.pi/gentle-ai/profile.json). This worktree falls back to the global routing; a clone pin still outranks it.');
  });

  it('Publish of what the file already says: Gentle Shell changed nothing, and it says so', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.pins.repo = 'fast';
    await run(operation('Publish to repo'));
    expectWrites(env, [setPin('repo', 'fast')]);
    said('The repository declaration (.pi/gentle-ai/profile.json) already said that; nothing changed.');
  });

  it('Use in this repo with edits, the pins changed meanwhile: the Save goes, no pin does, and it says to press again', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.fake.externalEdit('pins', () => (env.fake.pins.local = 'deep'));
    await run(operation('Use in this repo'));
    expectWrites(env, [SAVED_FAST]);
    expect(env.fake.pins.local).toBe('deep');
    said('Saved "fast". The repository pins changed since you pressed it, so nothing was written to them; check them and press again.');
    await run(operation('Use in this repo'));
    expect(env.writes().at(-1)).toEqual(setPin('local', 'fast', 2));
  });

  it('Publish with edits, the pins changed meanwhile: asks again, and the answer goes with the new direction and revision', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    await press('Publish to repo (committed file)');
    env.fake.externalEdit('pins', () => (env.fake.pins.repo = 'fast'));
    await pressIn('Publish "fast" to repo?', 'Publish to repo (committed file)');
    expectWrites(env, [SAVED_FAST]);
    await pressIn('Unpublish "fast" from repo?', 'Unpublish from repo');
    expectWrites(env, [SAVED_FAST, setPin('repo', null, 2)]);
  });
});

describe('Import', () => {
  it('a profile of that name written elsewhere meanwhile is not overwritten; the next try asks to replace it', async () => {
    const env = await openEditor({ selected: 'fast' });
    const theirs = { scout: { model: 'a/b' } };
    await press('Import a profile…');
    await typeIn('Profile export (JSON)', exportOf('night', NIGHT));
    await pressIn('Import a profile…', 'Import');
    env.fake.externalEdit('profiles', () => ((env.fake.profiles.profiles as Rec).night = theirs));
    await pressIn('Import profile?', 'Import');
    said(/^Not saved: the profiles store changed in Gentle Shell/);
    expect((env.fake.profiles.profiles as Rec).night).toEqual(theirs);
    expect(button('night')).toBeTruthy();
    await press('Import a profile…');
    await typeIn('Profile export (JSON)', exportOf('night', NIGHT));
    await pressIn('Import a profile…', 'Import');
    await pressIn('Replace profile?', 'Replace');
    expectWrites(env, [FIRST_WRITE.Import, setProfiles({ balanced, deep, fast, night: NIGHT }, 2)]);
  });
});

describe('the seed of a missing store', () => {
  const SEED = setConfig('profiles', { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: { current: { worker: { model: 'anthropic/claude-opus-4-1' } } }, active: 'current' }, 'w-profiles-global-1');
  const missing = () => openEditor({ prepare: (fake) => (fake.storeStatus.profiles = 'missing') });
  const create = async (times = 1) => {
    await press('Create the profiles store');
    await pressIn('Create the profiles store?', 'Create', times);
  };

  it('refused: says why, and it can be tried again', async () => {
    const env = await missing();
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await create();
    said('Not saved: disk full');
    expect(isOff('Create the profiles store')).toBe(false);
    await create();
    expectWrites(env, [SEED, SEED]);
    expectSelected('current');
  });

  it('pressed twice at once: one request', async () => {
    const env = await missing();
    await create(2);
    expectWrites(env, [SEED]);
    said('Seeded the "current" profile in the profiles store from the routing currently in effect.');
  });

  it('unknown outcome: said so, and the store read again shows what is there', async () => {
    const env = await missing();
    env.fake.configAnswer = { surprise: true };
    await create();
    expectWrites(env, [SEED]);
    said(UNKNOWN('profiles'));
    expect(button('current, default')).toBeTruthy();
  });

  it('written elsewhere meanwhile: not overwritten, and that store is shown', async () => {
    const env = await missing();
    await press('Create the profiles store');
    env.fake.externalEdit('profiles', () => delete env.fake.storeStatus.profiles);
    await pressIn('Create the profiles store?', 'Create');
    expectWrites(env, [SEED]);
    said(/^Not saved: the profiles store changed in Gentle Shell/);
    expect(button('balanced, default')).toBeTruthy();
  });
});

describe('applying and clearing', () => {
  const answerLost = (env: Editor) => {
    const write = env.link.write.bind(env.link);
    env.link.write = async (...asked) => {
      await write(...asked);
      throw new Error('no answer in time');
    };
  };
  const answering = (fake: FakeDesktop, method: string, answer: Rec) => {
    const serve = fake.answer.bind(fake);
    fake.answer = (session, asked, params) => (asked === method ? answer : serve(session, asked, params));
  };

  it.each([
    ['Make default', 'default'],
    ['Use in this session', 'session'],
  ] as const)('%s, the answer lost: unknown, both stores and the binding read again, never sent twice', async (name, mode) => {
    const env = await openEditor({ selected: 'fast' });
    answerLost(env);
    await run(operation(name));
    expect(env.writes()).toEqual([applied(mode)]);
    expect(env.since()).toEqual(['apply_profile', 'get_config profiles', 'get_config pins', 'get_profile_binding']);
    said('The outcome is unknown: "fast" may or may not have been applied (no answer in time). Profiles is reading Gentle Shell’s state again before another change.');
    expect(isOff('Make default')).toBe(false);
  });

  it('an answer that names another profile reads everything again', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.applyAnswer = { profile: 'deep', mode: 'session', status: 'applied', notes: [] };
    await run(operation('Use in this session'));
    expect(env.since()).toEqual(['apply_profile', 'get_config profiles', 'get_config pins', 'get_profile_binding']);
  });

  it('applied with nothing to say: names the profile', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.applyAnswer = { profile: 'fast', mode: 'session', status: 'applied', notes: [] };
    await run(operation('Use in this session'));
    said('Applied "fast".');
  });

  it('not applied with nothing to say: names the profile', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.notApplied = { profile: 'fast', notes: [] };
    await run(operation('Use in this session'));
    said('Gentle Shell did not apply "fast".');
    expect(env.since()).toEqual(['apply_profile']);
  });

  it('a confirmation without its token: not applied, no question', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.applyAnswer = { profile: 'fast', mode: 'session', status: 'confirmation_required', confirmation: { title: 'Sure?' } };
    await run(operation('Use in this session'));
    said('"fast" was not applied: Gentle Shell sent a confirmation without its token.');
    expect(screen.queryByText('Sure?')).toBeNull();
    expect(env.writes()).toHaveLength(1);
  });

  it('a token gone stale asks again with the new one', async () => {
    const env = await openEditor({ selected: 'deep', prepare: (fake) => (fake.staleTokens = 1) });
    await press('Use in this session');
    await pressIn('Use “deep” in this session?', 'Apply');
    await pressIn('Use “deep” in this session?', 'Apply');
    expect(env.writes().map((w) => w.params.confirmation)).toEqual([undefined, 'tok-deep-1', 'tok-deep-2']);
    said('The orchestrator follows “deep” in this session.');
  });

  it.each<[string, Rec, string]>([
    ['cleared, with nothing under it', { ok: true, data: { status: 'cleared', binding: { profile: null } } }, 'Cleared the session binding. This session is back on the routing without a session profile.'],
    ['not cleared', { ok: true, data: { status: 'not_cleared' } }, 'Gentle Shell could not confirm the clear; run /gentle:profiles in the terminal to see why.'],
    ['a status it does not know', { ok: true, data: { status: 'queued' } }, 'The answer to the clear did not match it.'],
    ['refused', { ok: false, error: { code: 'failed', message: 'no session' } }, 'The session binding was not cleared: no session'],
  ])('Clear session binding, %s: says so, reads the binding again, never sent twice', async (_what, answer, text) => {
    const env = await openEditor({ selected: 'fast' });
    answering(env.fake, 'clear_profile_binding', answer);
    await run(operation('Clear session binding'));
    said(text);
    expect(env.since()).toEqual(['clear_profile_binding', 'get_profile_binding']);
  });

  it('Clear session binding, the answer lost: unknown, the binding read again, never sent twice', async () => {
    const env = await openEditor({ selected: 'fast' });
    answerLost(env);
    await run(operation('Clear session binding'));
    said('The outcome is unknown: the session binding may or may not have been cleared (no answer in time). Profiles is reading it again.');
    expect(env.since()).toEqual(['clear_profile_binding', 'get_profile_binding']);
  });

  it('Clear session binding leaves unsaved edits as they are', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    await run(operation('Clear session binding'));
    expect(env.writes()).toEqual([cleared]);
    said('1 unsaved');
  });
});
