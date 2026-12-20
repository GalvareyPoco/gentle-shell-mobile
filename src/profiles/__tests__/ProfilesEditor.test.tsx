import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { NavigationContext } from '@react-navigation/native';

import { DesktopLink, WRITE_LIVE_LIMIT_MS } from '../../controls/desktopLink';
import type { Clock } from '../../relay/clock';
import * as desktopAnswers from '../../relay/desktop';
import type { FakeDesktop } from '../../relay/fakeControls';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { ProfilesEditor } from '../ProfilesEditor';

type Rec = Record<string, unknown>;

const FOLDER = '/home/me/shop';
const INVALID = 'Cannot open agent profiles because Gentle Shell reports its profiles store as invalid. Fix or remove profiles.json, then open Profiles again.';

async function open(options: { session?: boolean; folder?: string | null; prepare?(fake: FakeDesktop): void; stopped?: boolean; clock?: Clock; navigation?: unknown } = {}) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: FOLDER, state: 'idle' }] });
  await pump();
  options.prepare?.(relay.host.desktop);
  const link = new DesktopLink(relay.client, 's1', options.clock ? { clock: options.clock } : undefined);
  if (options.stopped) link.stop();
  const desktop = () =>
    relay.sent('desktop').map((m) => {
      const { method, params } = JSON.parse(String(m.payload)) as { method: string; params: Rec };
      return { method, params };
    });
  const writes = () => desktop().filter((d) => !d.method.startsWith('get_') && d.method !== 'list_agent_definitions');
  const configWrites = (store?: string) => writes().filter((d) => d.method === 'set_config' && (!store || d.params.store === store));
  const session = options.session !== false;
  const folder = options.folder !== undefined ? options.folder : session ? FOLDER : null;
  const editor = <ProfilesEditor link={link} machine="Workstation" session={session} folder={folder} />;
  const view = await render(options.navigation ? <NavigationContext.Provider value={options.navigation as never}>{editor}</NavigationContext.Provider> : editor);
  await pump();
  return { relay, link, desktop, writes, configWrites, view, fake: relay.host.desktop };
}

const press = async (label: string | RegExp) => {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: label })));
  await pump();
};
const pressIn = async (sheet: string, label: string | RegExp) => {
  await act(async () => fireEvent.press(within(screen.getByLabelText(sheet)).getByRole('button', { name: label })));
  await pump();
};
const editEffort = async (agent: string, from: string, to: string) => {
  await press(`Effort for ${agent}: ${from}`);
  await pressIn(`Effort for ${agent} sheet`, to);
};
const disabled = (label: string | RegExp) => screen.getByRole('button', { name: label }).props.accessibilityState?.disabled === true;

/** Press every button, radio and switch on the screen, three rounds (sheets open and their buttons get pressed next). */
async function pressEverything() {
  for (let round = 0; round < 3; round++) {
    for (const role of ['button', 'radio', 'switch'] as const) {
      for (const element of screen.queryAllByRole(role)) {
        try {
          await act(async () => fireEvent.press(element));
        } catch {
          // Gone after an earlier press.
        }
        await pump();
      }
    }
  }
}

describe('ProfilesEditor: reading', () => {
  it('lists the profiles with the default marked and shows the selected one’s header and routes, writing nothing', async () => {
    const env = await open();
    expect(screen.getByRole('button', { name: 'balanced, default' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('button', { name: 'deep' })).toBeTruthy();
    expect(screen.getByText('Agent-model routing snapshots, like /gentle:profiles.')).toBeTruthy();
    expect(screen.getByText('Default for new sessions')).toBeTruthy();
    expect(screen.getByText('Global default: balanced')).toBeTruthy();
    expect(screen.getByText('Repo pin: local none · declaration none')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Organic' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('radio', { name: 'Off' }).props.accessibilityState).toMatchObject({ selected: true });
    for (const key of ['orchestrator', 'every agent', 'scout', 'reviewer', 'my-helper', 'future-agent']) expect(screen.getByTestId(`route-${key}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Model for orchestrator: claude-sonnet-4-5' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Effort for orchestrator: medium' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Model for future-agent: openai/gpt-5' })).toBeTruthy();
    expect(env.writes()).toEqual([]);
    expect(env.desktop().map((d) => d.method)).toEqual(expect.arrayContaining(['get_config', 'get_profile_binding', 'list_agent_definitions']));
    expect(env.desktop().filter((d) => d.method === 'get_config').map((d) => d.params.store)).toEqual(expect.arrayContaining(['profiles', 'pins', 'profile_fallbacks']));
  });
});

describe('ProfilesEditor: a store that is not ok (F1)', () => {
  it('invalid: shows the desktop’s error and nothing pressed ever writes', async () => {
    const env = await open({ prepare: (fake) => (fake.storeStatus.profiles = 'invalid') });
    expect(screen.getByText(INVALID)).toBeTruthy();
    expect(screen.queryByText('No profiles left. Create one with New.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await pressEverything();
    expect(env.writes()).toEqual([]);
    expect(env.fake.configWrites).toEqual([]);
  });

  it('becoming invalid on a re-read (after a conflict) shows the error and writes nothing more', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    env.fake.externalEdit('profiles', () => (env.fake.storeStatus.profiles = 'invalid'));
    await press('Save');
    expect(env.configWrites()).toHaveLength(1);
    expect(screen.getByText(INVALID)).toBeTruthy();
    await pressEverything();
    expect(env.configWrites()).toHaveLength(1);
    expect(env.writes()).toHaveLength(1);
  });

  it('missing: says so and seeds the desktop’s "current" profile only on an explicit action', async () => {
    const env = await open({ prepare: (fake) => (fake.storeStatus.profiles = 'missing') });
    expect(screen.getByText('Gentle Shell on Workstation has no profiles store yet. Create it to start editing profiles; nothing is written until you do.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    expect(env.writes()).toEqual([]);
    await press('Create the profiles store');
    expect(screen.getByText('Create the profiles store?')).toBeTruthy();
    expect(screen.getByText('Writes Workstation’s profiles.json with one profile, "current", holding the routing in effect (1 route), and makes it the default for new sessions.')).toBeTruthy();
    await pressIn('Create the profiles store? sheet', 'Cancel');
    expect(env.writes()).toEqual([]);
    await press('Create the profiles store');
    await pressIn('Create the profiles store? sheet', 'Create');
    expect(env.configWrites()).toEqual([
      {
        method: 'set_config',
        params: {
          store: 'profiles',
          data: { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: { current: { worker: { model: 'anthropic/claude-opus-4-1' } } }, active: 'current' },
          expectedRevision: 'w-profiles-global-1',
        },
      },
    ]);
    expect(screen.getByText('Seeded the "current" profile in the profiles store from the routing currently in effect.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'current, default' })).toBeTruthy();
  });

  it('missing, with the routing in effect unreadable: says "current" starts empty, as the desktop seeds it', async () => {
    const env = await open({
      prepare: (fake) => {
        fake.storeStatus.profiles = 'missing';
        fake.readFailures.models = { code: 'config_unavailable', message: 'models.json is busy' };
      },
    });
    await press('Create the profiles store');
    expect(screen.getByText('Writes Workstation’s profiles.json with one profile, "current", holding no routes (every agent inherits); no default is set. The routing in effect could not be read (models.json is busy), so "current" starts empty.')).toBeTruthy();
    await pressIn('Create the profiles store? sheet', 'Create');
    expect((env.configWrites()[0].params.data as Rec).profiles).toEqual({ current: {} });
  });

  it.each([
    ['unserved', (fake: FakeDesktop) => fake.refuse.add('get_config'), "Workstation's Gentle Shell doesn't serve its profiles to this app, so they can't be shown or changed here; this computer's profiles are never used for it. Update gentle-pi on Workstation, or run /gentle:profiles in a terminal there."],
    ['failed', (fake: FakeDesktop) => (fake.readFailures.profiles = { code: 'config_unavailable', message: 'profiles.json is locked' }), 'Cannot open agent profiles: profiles.json is locked'],
  ])('a read that fails (%s) says why and writes nothing', async (_kind, prepare, text) => {
    const env = await open({ prepare });
    expect(screen.getByText(text)).toBeTruthy();
    await pressEverything();
    expect(env.writes()).toEqual([]);
  });

  it('a read with the link down says so and writes nothing', async () => {
    const env = await open({ stopped: true });
    expect(screen.getByText("The connection to Workstation's session is down, so its profiles can't be read. Open Profiles again once the tab is back.")).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });

  it('pins invalid: the pin actions and Delete are off with the reason; the profiles still save', async () => {
    const env = await open({ prepare: (fake) => (fake.storeStatus.pins = 'invalid') });
    expect(screen.getByText('Gentle Shell reports the repository pins as invalid. Fix or remove the invalid pin file, then open Profiles again; until then the pin actions and Delete are off.')).toBeTruthy();
    expect(disabled('Use in this repo')).toBe(true);
    expect(disabled('Publish to repo')).toBe(true);
    await press('fast');
    await press('Delete');
    expect(screen.getByText('Delete waits until the repository pins can be read: a pinned profile can’t be deleted, and Profiles can’t tell whether "fast" is.')).toBeTruthy();
    expect(screen.queryByText('Delete profile?')).toBeNull();
    expect(env.writes()).toEqual([]);
    await editEffort('orchestrator', 'low', 'high');
    await press('Save');
    expect(env.configWrites('profiles')).toHaveLength(1);
    expect(env.configWrites('pins')).toHaveLength(0);
  });

  it('pins unreadable: Delete is blocked until they can be read', async () => {
    const env = await open({ prepare: (fake) => (fake.readFailures.pins = { code: 'config_unavailable', message: 'git is busy' }) });
    expect(screen.getByText('The repository pins could not be read: git is busy. Until they can, the pin actions and Delete are off (a pinned profile can’t be deleted, and Profiles can’t tell which one is).')).toBeTruthy();
    await press('fast');
    await press('Delete');
    expect(screen.getByText('Delete waits until the repository pins can be read: a pinned profile can’t be deleted, and Profiles can’t tell whether "fast" is.')).toBeTruthy();
    expect(disabled('Use in this repo')).toBe(true);
    expect(env.writes()).toEqual([]);
  });
});

describe('ProfilesEditor: a document this app can’t carry back unchanged (F7)', () => {
  const doc = (extra: string, profiles = '"balanced":{"orchestrator":{"model":"claude-sonnet-4-5"}},"deep":{}') =>
    `{"kind":"gentle-pi.agent_model_profiles","version":1,"active":"balanced","profiles":{${profiles}}${extra}}`;

  it.each([
    ['an integer above 2^53', ',"teamNotes":{"id":12345678901234567890}', 'the number 12345678901234567890 at teamNotes.id'],
    ['a very precise decimal', ',"teamNotes":{"weight":0.10000000000000000001}', 'the number 0.10000000000000000001 at teamNotes.weight'],
    ['a number a double can’t hold', ',"teamNotes":{"huge":1e400}', 'the number 1e400 at teamNotes.huge'],
  ])('%s: read-only, with the reason, and no profiles write whatever is pressed', async (_what, extra, problem) => {
    const env = await open({ prepare: (fake) => fake.setRaw('profiles', doc(extra)) });
    expect(screen.getByRole('button', { name: 'balanced, default' })).toBeTruthy();
    expect(screen.getByText(`Profiles can’t change this store from here: ${problem} would not come back as read through this app, so a save could alter it. Edit it on the desktop or in a terminal with /gentle:profiles.`)).toBeTruthy();
    for (const label of ['New', 'Duplicate', 'Delete', 'Save', 'All Fast', 'Model for orchestrator: claude-sonnet-4-5']) expect(disabled(label)).toBe(true);
    await pressEverything();
    expect(env.configWrites('profiles')).toEqual([]);
  });

  it('integer-like profile names ("10", "9", "2") among the others: read-only, naming them', async () => {
    const env = await open({ prepare: (fake) => fake.setRaw('profiles', doc('', '"balanced":{},"10":{},"9":{},"2":{},"deep":{}')) });
    expect(screen.getByText('Profiles can’t change this store from here: the key "10" at profiles; the key "9" at profiles; the key "2" at profiles would not come back as read through this app, so a save could alter it. Edit it on the desktop or in a terminal with /gentle:profiles.')).toBeTruthy();
    await pressEverything();
    expect(env.configWrites('profiles')).toEqual([]);
  });

  it('a request over the channel’s 64 KiB is refused before it is sent, the draft kept', async () => {
    const env = await open({ prepare: (fake) => fake.setRaw('profiles', doc(`,"teamNotes":{"text":"${'x'.repeat(70000)}"}`)) });
    await editEffort('every agent', 'inherit', 'low');
    await press('Save');
    expect(screen.getByText(/^Not saved: the profiles store would be \d+ bytes as a request, and Gentle Shell's Desktop channel takes at most 65536 bytes\. Nothing was sent\.$/)).toBeTruthy();
    expect(env.fake.configWrites).toEqual([]);
    expect(screen.getByText(/unsaved$/)).toBeTruthy();
  });
});

describe('ProfilesEditor: the draft and Save', () => {
  it('keeps an edit local until Save, then sends one set_config with the document as read plus the edit', async () => {
    const env = await open();
    const before = JSON.parse(JSON.stringify(env.fake.profiles)) as Rec;
    await editEffort('orchestrator', 'medium', 'high');
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(env.writes()).toEqual([]);
    await press('Save');
    const expected = JSON.parse(JSON.stringify(before)) as Rec;
    ((expected.profiles as Rec).balanced as Rec).orchestrator = { model: 'claude-sonnet-4-5', thinking: 'high' };
    expect(env.writes()).toEqual([{ method: 'set_config', params: { store: 'profiles', data: expected, expectedRevision: 'w-profiles-global-1' } }]);
    expect(JSON.stringify(env.fake.profiles)).toBe(JSON.stringify(expected));
    expect(screen.getByText('Saved "balanced".')).toBeTruthy();
    expect(screen.queryByText('1 unsaved')).toBeNull();
  });

  it('a Gentle Shell that normalizes on write: the editor shows what came back and says the store was rewritten', async () => {
    const env = await open({ prepare: (fake) => (fake.normalizing = true) });
    await editEffort('orchestrator', 'medium', 'high');
    await press('Save');
    const kept = (env.fake.profiles.profiles as Rec).balanced as Rec;
    expect(kept['future-agent']).toEqual({ model: 'openai/gpt-5', thinking: 'high' });
    expect(env.fake.profiles.teamNotes).toEqual({ owner: 'platform', since: 3 });
    expect(screen.getByText('Saved "balanced". Gentle Shell rewrote the store in its own form as it saved it (unknown fields or entries may have been dropped); what it kept is shown.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Effort for orchestrator: high' })).toBeTruthy();
  });

  it('two Saves in one frame send one set_config', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    const save = screen.getByRole('button', { name: 'Save' });
    await act(async () => {
      fireEvent.press(save);
      fireEvent.press(save);
      fireEvent.press(save);
    });
    await pump();
    expect(env.configWrites()).toHaveLength(1);
  });

  it('a refused write keeps the draft, writes nothing and says why', async () => {
    const env = await open();
    const before = JSON.stringify(env.fake.profiles);
    await editEffort('orchestrator', 'medium', 'high');
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await press('Save');
    expect(screen.getByText('Not saved: disk full')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(JSON.stringify(env.fake.profiles)).toBe(before);
  });

  it('a conflict keeps the draft, reads the store again and never retries', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    env.fake.externalEdit('profiles');
    const reads = env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profiles').length;
    await press('Save');
    expect(screen.getByText(/^Not saved: the profiles store changed in Gentle Shell since Profiles read it\./)).toBeTruthy();
    expect(env.configWrites()).toHaveLength(1);
    expect(env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profiles').length).toBe(reads + 1);
    expect(screen.getByText('1 unsaved')).toBeTruthy();
  });

  it('an answer that can’t be read: "the outcome is unknown", never "Not saved"; the store is read again before another write', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    env.fake.configAnswer = { surprise: true };
    const reads = env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profiles').length;
    await press('Save');
    expect(screen.getByText(/^The outcome is unknown: .+\. Gentle Shell may or may not have written the profiles store\. Profiles is reading it again before allowing another change; your unsaved edits stay\.$/)).toBeTruthy();
    expect(screen.queryByText(/^Not saved/)).toBeNull();
    expect(env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profiles').length).toBe(reads + 1);
    // The write had landed: the store read again holds it, so nothing is left unsaved.
    expect(screen.getByRole('button', { name: 'Effort for orchestrator: high' })).toBeTruthy();
    expect(screen.queryByText('1 unsaved')).toBeNull();
    expect(env.configWrites()).toHaveLength(1);
  });

  it('a detach after sending: the outcome is unknown, the draft stays, and nothing more is written until the store is read again', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    env.fake.swallow.add('set_config');
    await press('Save');
    await act(async () => env.link.stop());
    await pump();
    expect(screen.getByText(/^The outcome is unknown: /)).toBeTruthy();
    expect(screen.queryByText(/^Not saved/)).toBeNull();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(screen.getByText(/^The profiles store could not be read again: .+\. Nothing can be changed here until it is; use Read again\.$/)).toBeTruthy();
    expect(disabled('Save')).toBe(true);
    await pressEverything();
    expect(env.configWrites()).toHaveLength(1);
  });

  it('a model is chosen from the machine’s models', async () => {
    const env = await open();
    await press('Model for scout: claude-haiku-4-5');
    const sheet = screen.getByLabelText('Model for scout sheet');
    await act(async () => fireEvent.changeText(within(sheet).getByLabelText('Search models or providers…'), 'opus'));
    await act(async () => fireEvent.press(within(sheet).getByRole('button', { name: 'anthropic/claude-opus-4-1' })));
    await pump();
    expect(screen.getByRole('button', { name: 'Model for scout: anthropic/claude-opus-4-1' })).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });
});

describe('ProfilesEditor: leaving a profile with unsaved edits (F2)', () => {
  it('switching asks: Cancel keeps the profile and its edits, sending nothing', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('deep');
    expect(screen.getByText('"balanced" has 1 unsaved edit(s)')).toBeTruthy();
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Cancel');
    expect(screen.getByRole('button', { name: 'balanced, default' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });

  it('Discard switches and drops the edits, sending nothing', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('deep');
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Discard');
    expect(screen.getByRole('button', { name: 'deep' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByText('1 unsaved')).toBeNull();
    expect(env.writes()).toEqual([]);
  });

  it('Save and continue saves, then switches', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('deep');
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Save and continue');
    expect(env.configWrites()).toHaveLength(1);
    expect((((env.fake.profiles.profiles as Rec).balanced as Rec).orchestrator as Rec).thinking).toBe('high');
    expect(screen.getByRole('button', { name: 'deep' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Saved. Showing "deep".')).toBeTruthy();
  });

  it('New with unsaved edits asks first; Discard then names the new profile', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('New');
    expect(screen.getByText('"balanced" has 1 unsaved edit(s)')).toBeTruthy();
    expect(screen.queryByLabelText('New empty profile')).toBeNull();
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Discard');
    expect(env.writes()).toEqual([]);
    await act(async () => fireEvent.changeText(screen.getByLabelText('New empty profile'), 'night'));
    await press('OK');
    expect(env.configWrites()).toHaveLength(1);
    expect((((env.configWrites()[0].params.data as Rec).profiles as Rec).balanced as Rec).orchestrator).toEqual({ model: 'claude-sonnet-4-5', thinking: 'medium' });
  });

  it('Duplicate with unsaved edits asks first; Save and continue saves, then names the copy', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('Duplicate');
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Save and continue');
    expect(env.configWrites()).toHaveLength(1);
    await act(async () => fireEvent.changeText(screen.getByLabelText('Duplicate as (empty = balanced-copy)'), ''));
    await press('OK');
    expect(env.configWrites()).toHaveLength(2);
    expect(((env.fake.profiles.profiles as Rec)['balanced-copy'] as Rec).orchestrator).toEqual({ model: 'claude-sonnet-4-5', thinking: 'high' });
  });

  it('Duplicate with unsaved edits, Cancel: nothing happens', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('Duplicate');
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Cancel');
    expect(screen.queryByLabelText('Duplicate as (empty = balanced-copy)')).toBeNull();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });
});

describe('ProfilesEditor: a profile deleted elsewhere (F3)', () => {
  it('a conflict’s re-read without the selected profile clears it and its draft and says so; Save never resurrects it', async () => {
    const env = await open();
    await press('deep');
    await editEffort('orchestrator', 'high', 'low');
    env.fake.externalEdit('profiles', () => delete (env.fake.profiles.profiles as Rec).deep);
    await press('Save');
    expect(screen.getByText('"deep" is no longer in Gentle Shell’s profiles store (deleted or renamed elsewhere), so it is no longer selected and its unsaved edits were dropped.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'deep' })).toBeNull();
    expect(screen.queryByText('1 unsaved')).toBeNull();
    await pressEverything();
    expect('deep' in (env.fake.profiles.profiles as Rec)).toBe(false);
    // Only the refused write (based on the document before the delete) ever carried it.
    expect(env.configWrites('profiles').slice(1).every((w) => !('deep' in ((w.params.data as Rec).profiles as Rec)))).toBe(true);
  });
});

describe('ProfilesEditor: profile actions', () => {
  it('New writes an empty profile and shows it', async () => {
    const env = await open();
    await press('New');
    await act(async () => fireEvent.changeText(screen.getByLabelText('New empty profile'), 'night'));
    await press('OK');
    const [write] = env.writes();
    expect(write.method).toBe('set_config');
    expect(((write.params.data as Rec).profiles as Rec).night).toEqual({});
    expect(screen.getByText('Profile "night" created.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'night' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('Duplicate through the UI copies the routing and the workflow under the name given', async () => {
    const env = await open();
    await press('deep');
    await press('Duplicate');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Duplicate as (empty = deep-copy)'), 'deeper'));
    await press('OK');
    expect(env.configWrites()).toHaveLength(1);
    expect((env.fake.profiles.profiles as Rec).deeper).toEqual({ orchestrator: { model: 'claude-opus-4-1', thinking: 'high' } });
    expect((env.fake.profiles.workflow as Rec).deeper).toEqual({ orchestratorMode: 'full-delegation' });
    expect(screen.getByText('Profile "deeper" duplicated from "deep".')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'deeper' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('Delete asks first with the desktop’s words; Cancel sends nothing; then it follows profile_fallbacks after the profiles write', async () => {
    const env = await open();
    await press('fast');
    await press('Delete');
    expect(screen.getByText('Delete profile?')).toBeTruthy();
    expect(screen.getByText('Delete profile "fast" from profiles.json? The routing in Workstation’s models.json is not changed. Its fallback chains in profile-fallbacks.json are removed too.')).toBeTruthy();
    await pressIn('Delete profile? sheet', 'Cancel');
    expect(env.writes()).toEqual([]);
    await press('Delete');
    await pressIn('Delete profile? sheet', 'Delete');
    expect(env.configWrites().map((w) => [w.params.store, w.params.expectedRevision])).toEqual([
      ['profiles', 'w-profiles-global-1'],
      ['profile_fallbacks', 'w-profile_fallbacks-global-1'],
    ]);
    expect(Object.keys(env.fake.profiles.profiles as Rec)).toEqual(['balanced', 'deep']);
    expect(env.fake.profiles.teamNotes).toEqual({ owner: 'platform', since: 3 });
    expect(env.fake.fallbacks).toEqual({ kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: { deep: { orchestrator: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5'] } } });
    expect(screen.getByText('Deleted "fast".')).toBeTruthy();
  });

  it('Delete of a profile without chains writes the profiles store only', async () => {
    const env = await open({ prepare: (fake) => (fake.fallbacks = { kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: {} }) });
    await press('fast');
    await press('Delete');
    expect(screen.getByText('Delete profile "fast" from profiles.json? The routing in Workstation’s models.json is not changed.')).toBeTruthy();
    await pressIn('Delete profile? sheet', 'Delete');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles']);
  });

  it('Delete whose fallbacks write fails says the profile is gone and its chains are still listed', async () => {
    const env = await open();
    env.fake.storeFailures.profile_fallbacks = { code: 'write_failed', message: 'disk full' };
    await press('fast');
    await press('Delete');
    await pressIn('Delete profile? sheet', 'Delete');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks']);
    expect('fast' in (env.fake.profiles.profiles as Rec)).toBe(false);
    expect('fast' in (env.fake.fallbacks.profiles as Rec)).toBe(true);
    expect(screen.getByText('Deleted "fast", but the profile fallbacks were not updated: disk full. They still list chains for "fast"; remove them with /gentle:profiles on Workstation.')).toBeTruthy();
  });

  it('Delete with the fallbacks unreadable says, before and after, that they are left as they are', async () => {
    const env = await open({ prepare: (fake) => (fake.readFailures.profile_fallbacks = { code: 'config_unavailable', message: 'busy' }) });
    expect(screen.getByText('The profile fallbacks could not be read, so a rename or delete leaves them as they are: busy')).toBeTruthy();
    await press('fast');
    await press('Delete');
    expect(screen.getByText('Delete profile "fast" from profiles.json? The routing in Workstation’s models.json is not changed. The profile fallbacks could not be read, so this delete leaves them as they are.')).toBeTruthy();
    await pressIn('Delete profile? sheet', 'Delete');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles']);
    expect(screen.getByText('Deleted "fast". The profile fallbacks could not be read, so any chains for "fast" are still listed there; check them with /gentle:profiles on Workstation.')).toBeTruthy();
  });

  it('Delete is refused when the profile has chains and the fallbacks can’t be carried back unchanged', async () => {
    const env = await open({
      prepare: (fake) =>
        fake.setRaw('profile_fallbacks', '{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"fast":{"orchestrator":["a/b"]}},"retries":12345678901234567890}'),
    });
    await press('fast');
    await press('Delete');
    expect(screen.getByText('Profile "fast" has fallback chains, and the profile fallbacks store can’t be written back from here: the number 12345678901234567890 at retries would not come back as read. Delete it on the desktop or with /gentle:profiles.')).toBeTruthy();
    expect(screen.queryByText('Delete profile?')).toBeNull();
    expect(env.writes()).toEqual([]);
  });

  it('the default profile can’t be deleted', async () => {
    const env = await open();
    await press('Delete');
    expect(screen.getByText('Profile balanced is active. Apply another profile before deleting it.')).toBeTruthy();
    expect(screen.queryByText('Delete profile?')).toBeNull();
    expect(env.writes()).toEqual([]);
  });

  it('Use in this session applies it there, showing Gentle Shell’s confirmation exactly', async () => {
    const env = await open();
    await press('deep');
    await press('Use in this session');
    expect(env.writes()).toEqual([{ method: 'apply_profile', params: { profile: 'deep', mode: 'session' } }]);
    expect(screen.getByText('Use “deep” in this session?')).toBeTruthy();
    await press('Apply');
    expect(env.writes()[1]).toEqual({ method: 'apply_profile', params: { profile: 'deep', mode: 'session', confirmation: 'tok-deep-1' } });
    expect(screen.getByText('The orchestrator follows “deep” in this session.')).toBeTruthy();
    expect(screen.getByText('Used in this session')).toBeTruthy();
  });

  it('Cancel on Gentle Shell’s apply confirmation sends nothing more', async () => {
    const env = await open();
    await press('deep');
    await press('Use in this session');
    await pressIn('Use “deep” in this session? sheet', 'Cancel');
    expect(env.writes()).toEqual([{ method: 'apply_profile', params: { profile: 'deep', mode: 'session' } }]);
    expect(screen.queryByText('Used in this session')).toBeNull();
  });

  it('Make default applies it as the default through Gentle Shell', async () => {
    const env = await open();
    await press('fast');
    await press('Make default');
    expect(env.writes()).toEqual([{ method: 'apply_profile', params: { profile: 'fast', mode: 'default' } }]);
    expect(env.fake.profiles.active).toBe('fast');
    expect(screen.getByText('Default for new sessions')).toBeTruthy();
    expect(screen.getByText('Global default: fast')).toBeTruthy();
  });

  it.each([
    ['not applied, with Gentle Shell’s notes', (fake: FakeDesktop) => (fake.notApplied = { profile: 'fast', notes: [{ level: 'warning', text: 'The fast tier needs a subscription.' }] }), 'The fast tier needs a subscription.'],
    ['an unknown status', (fake: FakeDesktop) => (fake.applyAnswer = { profile: 'fast', mode: 'default', status: 'queued' }), '"fast" was not applied: Gentle Shell answered the apply with an unknown status: queued.'],
    ['a refusal', (fake: FakeDesktop) => (fake.applyFailure = { code: 'unknown_profile', message: 'No profile named fast' }), '"fast" was not applied: No profile named fast'],
    ['busy', (fake: FakeDesktop) => (fake.applyFailure = { code: 'profile_apply_busy', message: 'A profile apply is already running.' }), '"fast" was not applied: A profile apply is already running.'],
    ['an answer naming another profile', (fake: FakeDesktop) => (fake.applyAnswer = { profile: 'deep', mode: 'default', status: 'applied', notes: [] }), '"fast" is not confirmed: the answer to the apply did not match it.'],
    ['an answer naming another mode', (fake: FakeDesktop) => (fake.applyAnswer = { profile: 'fast', mode: 'session', status: 'applied', notes: [] }), '"fast" is not confirmed: the answer to the apply did not match it.'],
  ])('Make default, %s: says so and never reports success', async (_what, prepare, text) => {
    const env = await open();
    await press('fast');
    prepare(env.fake);
    await press('Make default');
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/^Applied/)).toBeNull();
    expect(screen.queryByText('Global default: fast')).toBeNull();
    expect(env.writes()).toHaveLength(1);
  });

  it('Use in this repo pins it for the clone through the pins store, naming the folder', async () => {
    const env = await open();
    expect(screen.getByText(`Pins are written for the repository of ${FOLDER}.`)).toBeTruthy();
    await press('Use in this repo');
    expect(env.writes()).toEqual([{ method: 'set_config', params: { store: 'pins', data: { source: 'local', profile: 'balanced' }, expectedRevision: 'w-pins-local-1' } }]);
    expect(screen.getByText('Pinned "balanced" for this clone. Subagent launches here resolve it; the orchestrator and other repositories keep their global routing.')).toBeTruthy();
    expect(screen.getByText('Used in this repo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop using in this repo' })).toBeTruthy();
  });

  it('a pin write conflict writes nothing, reads the pins again and never retries', async () => {
    const env = await open();
    env.fake.externalEdit('pins');
    const reads = env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'pins').length;
    await press('Use in this repo');
    expect(env.configWrites('pins')).toHaveLength(1);
    expect(env.fake.pins.local).toBeNull();
    expect(screen.getByText(/^Not saved: the pins store changed in Gentle Shell since Profiles read it\./)).toBeTruthy();
    expect(env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'pins').length).toBe(reads + 1);
  });

  it('Publish to repo asks first, naming the profile, the folder and the direction; Cancel sends nothing; then it writes the declaration', async () => {
    const env = await open();
    await press('Publish to repo');
    expect(screen.getByText('Publish "balanced" to repo?')).toBeTruthy();
    expect(screen.getByText(`Declares "balanced" in the committed .pi/gentle-ai/profile.json of the repository of ${FOLDER}.`)).toBeTruthy();
    await pressIn('Publish "balanced" to repo? sheet', 'Cancel');
    expect(env.writes()).toEqual([]);
    await press('Publish to repo');
    await pressIn('Publish "balanced" to repo? sheet', 'Publish to repo');
    expect(env.writes()).toEqual([{ method: 'set_config', params: { store: 'pins', data: { source: 'repo', profile: 'balanced' }, expectedRevision: 'w-pins-repo-1' } }]);
    expect(env.fake.pins.repo).toBe('balanced');
  });

  it('Clear session binding asks first; Cancel sends nothing; then it clears it there', async () => {
    const env = await open();
    env.fake.bindings.set('s1', { kind: 'explicit', profile: 'deep', origin: 'session' });
    await press('Clear session binding');
    await pressIn('Clear session binding? sheet', 'Cancel');
    expect(env.writes()).toEqual([]);
    await press('Clear session binding');
    await pressIn('Clear session binding? sheet', 'Clear session binding');
    expect(env.writes()).toEqual([{ method: 'clear_profile_binding', params: {} }]);
    expect(screen.getByText('Cleared the session binding. This session is back on "balanced".')).toBeTruthy();
  });

  it('without a session of its own, the session actions are not offered and the pin actions are off with the reason', async () => {
    const env = await open({ session: false });
    expect(screen.queryByRole('button', { name: 'Use in this session' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear session binding' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Make default' })).toBeTruthy();
    expect(screen.getByText('Use in this repo and Publish to repo are off: Profiles was opened without a session of its own, so it can’t name the folder a pin would be written in. Open Profiles from a tab in that folder.')).toBeTruthy();
    expect(disabled('Use in this repo')).toBe(true);
    expect(disabled('Publish to repo')).toBe(true);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Use in this repo' })));
    await pump();
    expect(env.configWrites('pins')).toEqual([]);
  });
});


/** Gentle Shell's profiles file changes elsewhere to hold a number the phone can't carry back, with a new revision. */
function unsafeElsewhere(fake: FakeDesktop) {
  fake.externalEdit('profiles');
  fake.setRaw('profiles', JSON.stringify({ ...fake.profiles, teamNotes: { id: 0 } }).replace('"id":0', '"id":12345678901234567890'));
}

const MAKE_DEFAULT_OFF = 'Make default is off: Gentle Shell would rewrite this file (profiles.json records the default), and this store can’t be changed from here. Make it the default on the desktop or with /gentle:profiles.';
const READ_ONLY_DRAFT = /^These actions save your unsaved edits first, and this store can’t be written from here: .+ Discard the edits to use them\.$/;

describe('ProfilesEditor: a read-only store is never written, whatever is pressed (B1)', () => {
  afterEach(() => jest.restoreAllMocks());

  /** The reproduction: an edit, the store turns unsafe elsewhere, Save conflicts and the re-read is read-only. */
  async function reproduce(variant: 'unsafe' | 'no text') {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    let spy: jest.SpyInstance | null = null;
    if (variant === 'unsafe') unsafeElsewhere(env.fake);
    else {
      env.fake.externalEdit('profiles');
      spy = jest.spyOn(desktopAnswers, 'desktopAnswerText').mockReturnValue(null);
    }
    await press('Save');
    expect(env.configWrites()).toHaveLength(1);
    expect(screen.getByText(/^Profiles can’t change this store from here: /)).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    return { env, restore: () => spy?.mockRestore() };
  }

  it.each(['unsafe', 'no text'] as const)('%s: Make default, Use in this session, Use in this repo and Publish are off with the reason; pressing each leaves exactly one set_config', async (variant) => {
    const { env, restore } = await reproduce(variant);
    for (const label of ['Make default', 'Use in this session', 'Use in this repo', 'Publish to repo']) expect(disabled(label)).toBe(true);
    expect(screen.getByText(READ_ONLY_DRAFT)).toBeTruthy();
    await press('Make default');
    await press('Use in this session');
    await press('Use in this repo');
    await press('Publish to repo');
    if (screen.queryByText(/^Publish "balanced" to repo\?$/)) await pressIn('Publish "balanced" to repo? sheet', 'Publish to repo');
    expect(env.configWrites()).toHaveLength(1);
    expect(env.writes()).toHaveLength(1);
    if (variant === 'unsafe') expect(screen.getAllByText(/the number 12345678901234567890 at teamNotes\.id/).length).toBeGreaterThan(0);
    restore();
  });

  it('without a draft, Make default stays off with the reason (Gentle Shell would rewrite profiles.json); Use in this session still applies (A4)', async () => {
    const { env } = await reproduce('unsafe');
    await press('Discard');
    expect(screen.queryByText('1 unsaved')).toBeNull();
    await press('fast');
    expect(disabled('Make default')).toBe(true);
    expect(screen.getByText(MAKE_DEFAULT_OFF)).toBeTruthy();
    expect(disabled('Use in this session')).toBe(false);
    await press('Use in this session');
    expect(env.configWrites()).toHaveLength(1);
    expect(env.writes().slice(1)).toEqual([{ method: 'apply_profile', params: { profile: 'fast', mode: 'session' } }]);
  });

  it('Make default on a writable store is on, without that reason (A4)', async () => {
    await open();
    expect(disabled('Make default')).toBe(false);
    expect(screen.queryByText(MAKE_DEFAULT_OFF)).toBeNull();
  });
});

describe('ProfilesEditor: leaving with unsaved edits', () => {
  function fakeNavigation() {
    const listeners = new Map<string, (e: unknown) => void>();
    const dispatched: unknown[] = [];
    const navigation = {
      addListener: (type: string, fn: (e: unknown) => void) => {
        listeners.set(type, fn);
        return () => listeners.delete(type);
      },
      dispatch: (action: unknown) => void dispatched.push(action),
      isFocused: () => true,
      goBack: () => undefined,
    };
    /** Back (Android's, the header's or a swipe) as react-navigation asks: `beforeRemove`; true when it was stopped. */
    const back = async () => {
      let prevented = false;
      const action = { type: 'GO_BACK' };
      await act(async () => listeners.get('beforeRemove')?.({ preventDefault: () => (prevented = true), data: { action } }));
      await pump();
      return prevented;
    };
    return { navigation, back, dispatched };
  }

  it('no edits: leaving is not stopped', async () => {
    const nav = fakeNavigation();
    await open({ navigation: nav.navigation });
    expect(await nav.back()).toBe(false);
  });

  it('with edits: asks Cancel / Discard / Save and continue; Cancel stays, Discard leaves sending nothing', async () => {
    const nav = fakeNavigation();
    const env = await open({ navigation: nav.navigation });
    await editEffort('orchestrator', 'medium', 'high');
    expect(await nav.back()).toBe(true);
    expect(screen.getByText('"balanced" has 1 unsaved edit(s)')).toBeTruthy();
    expect(screen.getByText('Save them before leaving Profiles, or discard them.')).toBeTruthy();
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Cancel');
    expect(nav.dispatched).toEqual([]);
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(await nav.back()).toBe(true);
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Discard');
    expect(nav.dispatched).toEqual([{ type: 'GO_BACK' }]);
    expect(env.writes()).toEqual([]);
  });

  it('with edits: Save and continue saves, then leaves', async () => {
    const nav = fakeNavigation();
    const env = await open({ navigation: nav.navigation });
    await editEffort('orchestrator', 'medium', 'high');
    expect(await nav.back()).toBe(true);
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Save and continue');
    expect(env.configWrites()).toHaveLength(1);
    expect(nav.dispatched).toEqual([{ type: 'GO_BACK' }]);
  });

  it('with edits and a store that can’t be saved: Save and continue is off; Discard still leaves', async () => {
    const nav = fakeNavigation();
    const env = await open({ navigation: nav.navigation });
    await editEffort('orchestrator', 'medium', 'high');
    unsafeElsewhere(env.fake);
    await press('Save');
    expect(await nav.back()).toBe(true);
    expect(within(screen.getByLabelText('"balanced" has 1 unsaved edit(s) sheet')).getByRole('button', { name: 'Save and continue' }).props.accessibilityState).toMatchObject({ disabled: true });
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Discard');
    expect(nav.dispatched).toEqual([{ type: 'GO_BACK' }]);
    expect(env.configWrites()).toHaveLength(1);
  });
});

describe('ProfilesEditor: a write never waits on a link that is not live', () => {
  function manualClock() {
    const timers: ({ fn: () => void; ms: number } | null)[] = [];
    const clock: Clock = {
      now: () => 0,
      setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1,
      clearTimeout: (h) => void (timers[h as number] = null),
    };
    const fire = async (ms: number) => {
      await act(async () => {
        for (let i = 0; i < timers.length; i++) {
          const t = timers[i];
          if (t && t.ms === ms) {
            timers[i] = null;
            t.fn();
          }
        }
      });
      await pump();
    };
    return { clock, fire };
  }
  const setStatus = async (link: DesktopLink, status: string) => {
    await act(async () => (link.conversation as unknown as { update(p: object): void }).update({ status }));
  };

  it('Save while the session reconnects: nothing is sent past the limit, the lock is let go, and it says the machine is not reachable', async () => {
    const time = manualClock();
    const env = await open({ clock: time.clock });
    await editEffort('orchestrator', 'medium', 'high');
    await setStatus(env.link, 'reconnecting');
    await press('Save');
    expect(disabled('Save')).toBe(true);
    await time.fire(WRITE_LIVE_LIMIT_MS);
    expect(screen.getByText('Not saved: Workstation is not reachable right now (its session was not ready within 5 seconds), so nothing was sent. Your unsaved edits stay; try again once it is back.')).toBeTruthy();
    await setStatus(env.link, 'live');
    await pump();
    expect(env.configWrites()).toEqual([]);
    expect(env.fake.configWrites).toEqual([]);
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(disabled('Save')).toBe(false);
  });

  it('Make default and Clear session binding: the same bound', async () => {
    const time = manualClock();
    const env = await open({ clock: time.clock });
    await press('fast');
    await setStatus(env.link, 'attaching');
    await press('Make default');
    await time.fire(WRITE_LIVE_LIMIT_MS);
    expect(screen.getByText('"fast" was not applied: Workstation is not reachable right now (its session was not ready within 5 seconds), so nothing was sent.')).toBeTruthy();
    await press('Clear session binding');
    await pressIn('Clear session binding? sheet', 'Clear session binding');
    await time.fire(WRITE_LIVE_LIMIT_MS);
    expect(screen.getByText('The session binding was not cleared: Workstation is not reachable right now (its session was not ready within 5 seconds), so nothing was sent.')).toBeTruthy();
    await setStatus(env.link, 'live');
    await pump();
    expect(env.writes()).toEqual([]);
  });
});

describe('ProfilesEditor: the Publish confirmation', () => {
  it('names the profile, the folder, the direction and that unsaved edits are saved first', async () => {
    await open({ prepare: (fake) => (fake.pins.repo = 'balanced') });
    await press('Unpublish from repo');
    expect(screen.getByText('Unpublish "balanced" from repo?')).toBeTruthy();
    expect(screen.getByText(`Removes the declaration of "balanced" from the committed .pi/gentle-ai/profile.json of the repository of ${FOLDER}.`)).toBeTruthy();
    await pressIn('Unpublish "balanced" from repo? sheet', 'Cancel');
    await editEffort('orchestrator', 'medium', 'high');
    await press('Unpublish from repo');
    expect(screen.getByText(`Removes the declaration of "balanced" from the committed .pi/gentle-ai/profile.json of the repository of ${FOLDER}. Your 1 unsaved edit(s) to "balanced" are saved first.`)).toBeTruthy();
  });

  it('the direction decided when it opened is the one sent; if the pins changed meanwhile nothing is written to them and it asks again', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('Publish to repo');
    expect(screen.getByText(`Declares "balanced" in the committed .pi/gentle-ai/profile.json of the repository of ${FOLDER}. Your 1 unsaved edit(s) to "balanced" are saved first.`)).toBeTruthy();
    // Meanwhile someone declares it: the save reads the pins again before the pin write.
    env.fake.pins.repo = 'balanced';
    env.fake.bump('pins');
    await pressIn('Publish "balanced" to repo? sheet', 'Publish to repo');
    expect(env.configWrites('profiles')).toHaveLength(1);
    expect(env.configWrites('pins')).toEqual([]);
    expect(env.fake.pins.repo).toBe('balanced');
    expect(screen.getByText('Saved "balanced". The repository pins changed since you were asked, so nothing was written to them; check the question again.')).toBeTruthy();
    expect(screen.getByText('Unpublish "balanced" from repo?')).toBeTruthy();
  });
});

describe('ProfilesEditor: a store that turns missing mid-session (N4)', () => {
  it('reads the seed source again, so "Create the profiles store" works', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    env.fake.externalEdit('profiles', () => (env.fake.storeStatus.profiles = 'missing'));
    await press('Save');
    expect(screen.getByText('Gentle Shell on Workstation has no profiles store yet. Create it to start editing profiles; nothing is written until you do.')).toBeTruthy();
    expect(disabled('Create the profiles store')).toBe(false);
    await press('Create the profiles store');
    await pressIn('Create the profiles store? sheet', 'Create');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profiles']);
    expect(screen.getByRole('button', { name: 'current, default' })).toBeTruthy();
  });
});

describe('ProfilesEditor: a write waiting for the session never goes after the screen is gone (A5)', () => {
  it('Save while the session reconnects, then the screen closes: nothing is sent once the session is live again', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    const conversation = env.link.conversation as unknown as { update(patch: object): void };
    await act(async () => conversation.update({ status: 'reconnecting' }));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Save' })));
    await pump();
    // The editor goes (its link is not stopped here): its own unmount cancels the wait.
    await act(async () => env.view.unmount());
    await act(async () => conversation.update({ status: 'live' }));
    await pump();
    expect(env.configWrites()).toEqual([]);
    expect(env.fake.configWrites).toEqual([]);
  });
});

describe('ProfilesEditor: a list_agent_definitions answer with entries that can’t be read', () => {
  it.each([
    ['a null entry', [null]],
    ['an entry without a name', [{}]],
    ['agents not a list', 'x'],
  ])('%s: skipped, the models are still read and nothing rejects unhandled', async (_name, agents) => {
    const env = await open({ prepare: (fake) => (fake.agentDefinitions = agents as unknown as Rec[]) });
    // Jest fails the running test on an unhandled rejection; let Node report one.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise<void>((resolve) => setImmediate(() => resolve()));
    expect(env.desktop().map((d) => d.method)).toContain('list_agent_definitions');
    expect(env.relay.commands()).toContainEqual({ type: 'get_available_models' });
    // The routes the profile names still show, and the machine's models are offered.
    expect(screen.getByTestId('route-orchestrator')).toBeTruthy();
    await press('Model for scout: claude-haiku-4-5');
    const sheet = screen.getByLabelText('Model for scout sheet');
    await act(async () => fireEvent.changeText(within(sheet).getByLabelText('Search models or providers…'), 'opus'));
    expect(within(sheet).getByRole('button', { name: 'anthropic/claude-opus-4-1' })).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });
});
