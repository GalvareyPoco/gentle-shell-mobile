import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import * as desktopAnswers from '../../relay/desktop';
import type { FakeDesktop } from '../../relay/fakeControls';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { ProfilesEditor } from '../ProfilesEditor';

jest.mock('../../ui/common', () => {
  const actual = jest.requireActual('../../ui/common');
  return { ...actual, Button: (props: { disabled?: boolean }) => actual.Button({ ...props, disabled: false }) };
});

type Rec = Record<string, unknown>;

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const READS = new Set(['get_config', 'get_profile_binding', 'list_agent_definitions']);

async function open(prepare?: (fake: FakeDesktop) => void) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  prepare?.(relay.host.desktop);
  const link = new DesktopLink(relay.client, 's1');
  const desktop = () =>
    relay.sent('desktop').map((m) => {
      const { method, params } = JSON.parse(String(m.payload)) as { method: string; params: Rec };
      return { method, params };
    });
  const configWrites = () => desktop().filter((d) => d.method === 'set_config');
  const acts = () => desktop().filter((d) => !READS.has(d.method));
  await render(<ProfilesEditor link={link} machine="Workstation" session folder="/home/me/shop" />);
  await pump();
  return { fake: relay.host.desktop as FakeDesktop, configWrites, desktop, acts };
}

const press = async (label: string) => {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: label })));
  await pump();
};
const pressIn = async (sheet: string, label: string) => {
  await act(async () => fireEvent.press(within(screen.getByLabelText(sheet)).getByRole('button', { name: label })));
  await pump();
};

describe('the write guard, with every button enabled', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each(['unsafe', 'no text'] as const)('%s: Save again, Make default, Use in this session, Use in this repo and Publish (confirmed) send no second set_config', async (variant) => {
    const env = await open();
    await press('Effort for orchestrator: medium');
    await pressIn('Effort for orchestrator sheet', 'high');
    env.fake.externalEdit('profiles');
    if (variant === 'unsafe') env.fake.setRaw('profiles', JSON.stringify({ ...env.fake.profiles, teamNotes: { id: 0 } }).replace('"id":0', '"id":12345678901234567890'));
    else jest.spyOn(desktopAnswers, 'desktopAnswerText').mockReturnValue(null);
    await press('Save');
    expect(env.configWrites()).toHaveLength(1);
    expect(screen.getByText(/^Profiles can’t change this store from here: /)).toBeTruthy();

    for (const label of ['Save', 'Make default', 'Use in this session', 'Use in this repo (this clone only)']) {
      await press(label);
      expect(env.configWrites()).toHaveLength(1);
    }
    await press('Publish to repo (committed file)');
    await pressIn('Publish "balanced" to repo? sheet', 'Publish to repo (committed file)');
    expect(env.configWrites()).toHaveLength(1);
    expect(env.desktop().filter((d) => !d.method.startsWith('get_') && d.method !== 'list_agent_definitions')).toHaveLength(1);
    expect(screen.getByText(/^Nothing was written: /)).toBeTruthy();
  });
});

const unsafeRaw = (fake: FakeDesktop) => fake.setRaw('profiles', JSON.stringify({ ...fake.profiles, teamNotes: { id: 0 } }).replace('"id":0', '"id":12345678901234567890'));
const editEffort = async () => {
  await press('Effort for orchestrator: medium');
  await pressIn('Effort for orchestrator sheet', 'high');
};

describe('the write guard on a store that is read-only or changes elsewhere, every button enabled', () => {
  it('B1 end to end: after every button, the one refused Save is the only request that acts', async () => {
    const env = await open();
    await editEffort();
    env.fake.externalEdit('profiles');
    unsafeRaw(env.fake);
    await press('Save');
    for (const label of ['Make default', 'Use in this session', 'Use in this repo (this clone only)']) await press(label);
    await press('Publish to repo (committed file)');
    await pressIn('Publish "balanced" to repo? sheet', 'Publish to repo (committed file)');
    expect(env.acts().map((a) => a.method)).toEqual(['set_config']);
    expect(env.fake.profiles.teamNotes).toEqual(JSON.parse('{"id":12345678901234567890}'));
  });

  it('a read-only store without a draft: Make default sends nothing and says why (A4)', async () => {
    const env = await open((fake) => unsafeRaw(fake));
    await press('fast');
    await press('Make default');
    expect(env.acts()).toEqual([]);
    expect(screen.getAllByText(/Gentle Shell would rewrite this file/).length).toBeGreaterThan(0);
  });

  it('Delete on a read-only store, no draft: nothing acts', async () => {
    const env = await open((fake) => unsafeRaw(fake));
    await press('deep');
    await press('Delete');
    if (screen.queryByLabelText('Delete profile? sheet')) await pressIn('Delete profile? sheet', 'Delete');
    expect(env.acts()).toEqual([]);
  });

  it('a draft, then New while the store turned unsafe elsewhere: Save and continue overwrites nothing', async () => {
    const env = await open();
    await editEffort();
    env.fake.externalEdit('profiles');
    unsafeRaw(env.fake);
    await press('New profile');
    await pressIn('"balanced" has 1 unsaved edit(s) sheet', 'Save and continue');
    expect(env.acts().map((a) => a.method)).toEqual(['set_config']);
    expect(env.fake.profiles.teamNotes).toEqual(JSON.parse('{"id":12345678901234567890}'));
    expect(Object.keys(env.fake.profiles.profiles as Rec)).toEqual(['balanced', 'deep', 'fast']);
  });

  it('the seed of a missing store that appears before Create: refused, the store that appeared is kept', async () => {
    const env = await open((fake) => (fake.storeStatus.profiles = 'missing'));
    await press('Create the profiles store');
    env.fake.externalEdit('profiles', () => {
      delete env.fake.storeStatus.profiles;
    });
    await pressIn('Create the profiles store? sheet', 'Create');
    expect(env.fake.configWrites).toHaveLength(1);
    expect(Object.keys(env.fake.profiles.profiles as Rec)).toEqual(['balanced', 'deep', 'fast']);
    expect(env.fake.profiles.active).toBe('balanced');
  });

  it('Delete when the fallbacks changed elsewhere to an unsafe number: the profile goes, the fallbacks are not overwritten, and it says so', async () => {
    const env = await open();
    await press('fast');
    await press('Delete');
    env.fake.externalEdit('profile_fallbacks');
    env.fake.setRaw('profile_fallbacks', JSON.stringify(env.fake.fallbacks).replace('"profiles":{', '"extra":12345678901234567890,"profiles":{'));
    await pressIn('Delete profile? sheet', 'Delete');
    expect(env.fake.configWrites.map((w) => w.store)).toEqual(['profiles', 'profile_fallbacks']);
    expect(JSON.stringify(env.fake.fallbacks)).toContain('"extra"');
    expect(Object.keys(env.fake.fallbacks.profiles as Rec)).toContain('fast');
    expect(screen.getByText(/^Deleted "fast", but the profile fallbacks were not updated: /)).toBeTruthy();
  });

  const ROUND_TRIP = 'Nothing was written: the number 12345678901234567890 at teamNotes.id in the profiles store would not come back as read through this app, so a write could alter it.';

  it('Rename on a store this app can’t carry back: nothing acts, the round-trip problem is named', async () => {
    const env = await open((fake) => unsafeRaw(fake));
    const before = JSON.stringify(env.fake.profiles);
    await press('deep');
    await press('Rename');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Rename "deep" to'), 'deeper'));
    await pressIn('Rename sheet', 'OK');
    expect(env.acts()).toEqual([]);
    expect(screen.getByText(ROUND_TRIP)).toBeTruthy();
    expect(JSON.stringify(env.fake.profiles)).toBe(before);
    expect(env.fake.pins).toEqual({ local: null, repo: null });
  });

  it('Import on a store this app can’t carry back: nothing acts, the round-trip problem is named', async () => {
    const env = await open((fake) => unsafeRaw(fake));
    const before = JSON.stringify(env.fake.profiles);
    await press('Import a profile…');
    await act(async () => fireEvent.changeText(screen.getByLabelText('Profile export (JSON)'), JSON.stringify({ kind: 'gentle-pi.agent_model_profile', version: 1, name: 'night', config: { scout: { model: 'a/b' } } })));
    await pressIn('Import a profile… sheet', 'Import');
    await pressIn('Import profile? sheet', 'Import');
    expect(env.acts()).toEqual([]);
    expect(screen.getByText(ROUND_TRIP)).toBeTruthy();
    expect(JSON.stringify(env.fake.profiles)).toBe(before);
  });

  it('invalid pins: Use in this repo and Publish send nothing', async () => {
    const env = await open((fake) => (fake.storeStatus.pins = 'invalid'));
    await press('Use in this repo (this clone only)');
    await press('Publish to repo (committed file)');
    if (screen.queryByLabelText('Publish "balanced" to repo? sheet')) await pressIn('Publish "balanced" to repo? sheet', 'Publish to repo (committed file)');
    expect(env.acts()).toEqual([]);
  });
});
