import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

import { DesktopLink } from '../../controls/desktopLink';
import type { FakeDesktop } from '../../relay/fakeControls';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { ProfilesEditor } from '../ProfilesEditor';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true), getStringAsync: jest.fn(async () => '') }));

type Rec = Record<string, unknown>;

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const FOLDER = '/home/me/shop';

async function open(options: { prepare?(fake: FakeDesktop): void; session?: boolean } = {}) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: FOLDER, state: 'idle' }] });
  await pump();
  options.prepare?.(relay.host.desktop);
  const link = new DesktopLink(relay.client, 's1');
  const desktop = () =>
    relay.sent('desktop').map((m) => {
      const { method, params } = JSON.parse(String(m.payload)) as { method: string; params: Rec };
      return { method, params };
    });
  const writes = () => desktop().filter((d) => !d.method.startsWith('get_') && d.method !== 'list_agent_definitions');
  const configWrites = (store?: string) => writes().filter((d) => d.method === 'set_config' && (!store || d.params.store === store));
  const session = options.session !== false;
  await render(<ProfilesEditor link={link} machine="Workstation" session={session} folder={session ? FOLDER : null} />);
  await pump();
  return { relay, link, desktop, writes, configWrites, fake: relay.host.desktop };
}

const press = async (label: string | RegExp) => {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: label })));
  await pump();
};
const pressIn = async (sheet: string, label: string | RegExp) => {
  await act(async () => fireEvent.press(within(screen.getByLabelText(sheet)).getByRole('button', { name: label })));
  await pump();
};
const type = async (label: string, text: string) => {
  await act(async () => fireEvent.changeText(screen.getByLabelText(label), text));
};
const disabled = (label: string | RegExp) => screen.getByRole('button', { name: label }).props.accessibilityState?.disabled === true;
const editEffort = async (agent: string, from: string, to: string) => {
  await press(`Effort for ${agent}: ${from}`);
  await pressIn(`Effort for ${agent} sheet`, to);
};
const rename = async (to: string, from: string) => {
  await press('Rename');
  await type(`Rename "${from}" to`, to);
  await pressIn('Rename sheet', 'OK');
};

beforeEach(() => {
  jest.mocked(Clipboard.setStringAsync).mockClear();
  jest.mocked(Clipboard.getStringAsync).mockReset().mockResolvedValue('');
});

describe('Rename (actions.rs submit_name, follow_rename_rpc)', () => {
  it('renames in place, then follows the fallbacks and the clone pin, one set_config per store', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: 'deep', repo: null }) });
    await press(/^deep(, repo)?$/);
    const before = JSON.stringify(env.fake.profiles);
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => [w.params.store, w.params.expectedRevision])).toEqual([
      ['profiles', 'w-profiles-global-1'],
      ['profile_fallbacks', 'w-profile_fallbacks-global-1'],
      ['pins', expect.any(String)],
    ]);
    expect(JSON.stringify(env.configWrites('profiles')[0].params.data)).toBe(before.replace('"deep":{', '"deeper":{').replace('"workflow":{"deep":', '"workflow":{"deeper":'));
    expect(env.fake.fallbacks).toEqual({ kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: { fast: { orchestrator: ['anthropic/claude-sonnet-4-5'] }, deeper: { orchestrator: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5'] } } });
    expect(env.configWrites('pins')[0].params.data).toEqual({ source: 'local', profile: 'deeper' });
    expect(env.fake.pins).toEqual({ local: 'deeper', repo: null });
    expect(screen.getByText('Profile "deep" renamed to "deeper". Updated the clone pin.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^deeper(, repo)?$/ }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByRole('button', { name: /^deep(,|$)/ })).toBeNull();
  });

  it('a committed declaration naming it is only reported, never written', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: null, repo: 'deep' }) });
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks']);
    expect(env.fake.pins).toEqual({ local: null, repo: 'deep' });
    expect(screen.getByText('Profile "deep" renamed to "deeper". The committed declaration .pi/gentle-ai/profile.json still names "deep"; Publish to repo republishes it.')).toBeTruthy();
  });

  it('a refused clone pin write says the pin still names the old profile; nothing is retried', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: 'deep', repo: null }) });
    env.fake.storeFailures.pins = { code: 'write_failed', message: 'git is busy' };
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks', 'pins']);
    expect(env.fake.pins).toEqual({ local: 'deep', repo: null });
    expect(screen.getByText('Profile "deep" renamed to "deeper". The clone pin was not updated: git is busy. It still names "deep"; select "deeper" and use Use in this repo.')).toBeTruthy();
  });

  it('the default follows; a profile without chains or pins writes the profiles store only; the session binding is left alone', async () => {
    const env = await open();
    await rename('main', 'balanced');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles']);
    expect(env.fake.profiles.active).toBe('main');
    expect(Object.keys(env.fake.profiles.profiles as Rec)).toEqual(['main', 'deep', 'fast']);
    expect(env.writes().filter((w) => w.method !== 'set_config')).toEqual([]);
    expect(screen.getByText('Profile "balanced" renamed to "main".')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'main, default' })).toBeTruthy();
  });

  it('unsaved edits stay as a draft on the renamed profile and are not written by the rename', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await rename('main', 'balanced');
    expect(env.configWrites()).toHaveLength(1);
    expect((((env.fake.profiles.profiles as Rec).main as Rec).orchestrator as Rec).thinking).toBe('medium');
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Effort for orchestrator: high' })).toBeTruthy();
  });

  it.each([
    ['no name', '', 'Profile "deep" unchanged: no new name entered.'],
    ['a taken name', 'fast', 'Profile already exists: fast.'],
    ['its own name', 'deep', 'Profile already exists: deep.'],
    ['an invalid name', '-x', 'Invalid profile name: "-x". Use 1-64 characters (letters, numbers, \'.\', \'_\', \'-\') starting with a letter or number.'],
    ['a reserved name', 'constructor', 'Invalid profile name: "constructor". Use 1-64 characters (letters, numbers, \'.\', \'_\', \'-\') starting with a letter or number.'],
    ['digits only', '42', 'Profile name "42" is made only of digits, and this app would move it to the front of the file, so it can\'t be added from here. Use another name, or add it on the desktop or in a terminal with /gentle:profiles.'],
  ])('%s: refused with the reason, nothing written', async (_what, name, text) => {
    const env = await open();
    await press(/^deep(, repo)?$/);
    await rename(name, 'deep');
    expect(screen.getByText(text)).toBeTruthy();
    expect(env.writes()).toEqual([]);
    expect(screen.getByRole('button', { name: 'deep' })).toBeTruthy();
  });

  it('a refused profiles write says why and follows nothing', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: 'deep', repo: null }) });
    await press(/^deep(, repo)?$/);
    const before = JSON.stringify(env.fake.profiles);
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await rename('deeper', 'deep');
    expect(screen.getByText('Not saved: disk full')).toBeTruthy();
    expect(env.configWrites()).toHaveLength(1);
    expect(JSON.stringify(env.fake.profiles)).toBe(before);
    expect(env.fake.pins.local).toBe('deep');
  });

  it('an answer lost after the rename landed: says so, reads the store again before any other write, and then follows it', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: 'deep', repo: null }) });
    await press(/^deep(, repo)?$/);
    env.fake.configAnswer = { surprise: true };
    const reads = env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profiles').length;
    await rename('deeper', 'deep');
    expect(screen.getByText(/^Gentle Shell’s answer was lost \(.+\), but its profiles store shows that the change was made\. Profile "deep" renamed to "deeper"\. Updated the clone pin\.$/)).toBeTruthy();
    expect(screen.queryByText(/^Not saved/)).toBeNull();
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks', 'pins']);
    expect(env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profiles').length).toBe(reads + 1);
  });

  it('a fallbacks write that fails after the rename says the chains still name the old profile', async () => {
    const env = await open();
    env.fake.storeFailures.profile_fallbacks = { code: 'write_failed', message: 'disk full' };
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks']);
    expect(screen.getByText('Profile "deep" renamed to "deeper". The profile fallbacks were not updated: disk full. They still list chains for "deep"; move them to "deeper" with /gentle:profiles on Workstation.')).toBeTruthy();
  });

  it('a new name that already has chains: they are overwritten in place by the old name’s (files.rs followed_fallbacks)', async () => {
    const env = await open({
      prepare: (fake) => (fake.fallbacks = { kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: { deeper: { orchestrator: ['stale/x'] }, deep: { orchestrator: ['a/b'] }, fast: { scout: ['c/d'] } } }),
    });
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks']);
    expect(JSON.stringify(env.configWrites('profile_fallbacks')[0].params.data)).toBe('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"deeper":{"orchestrator":["a/b"]},"fast":{"scout":["c/d"]}}}');
    expect(screen.getByText('Profile "deep" renamed to "deeper".')).toBeTruthy();
  });

  it('the old name without chains and stale chains under the new name: the fallbacks are not written, the stale chains stay', async () => {
    const stale = { kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: { night: { orchestrator: ['stale/x'] }, deep: { orchestrator: ['a/b'] } } };
    const env = await open({ prepare: (fake) => (fake.fallbacks = JSON.parse(JSON.stringify(stale)) as Rec) });
    await rename('night', 'balanced');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles']);
    expect(env.fake.fallbacks).toEqual(stale);
    expect(screen.getByText('Profile "balanced" renamed to "night".')).toBeTruthy();
  });

  const unknownFallbacks = (fake: FakeDesktop, rereadFails: boolean) => {
    const answer = fake.answer.bind(fake);
    jest.spyOn(fake, 'answer').mockImplementation((session, method, params) => {
      if (method === 'set_config' && params.store === 'profile_fallbacks') {
        fake.configAnswer = { surprise: true };
        if (rereadFails) fake.readFailures.profile_fallbacks = { code: 'config_unavailable', message: 'disk asleep' };
      }
      return answer(session, method, params);
    });
  };
  const UNKNOWN_FALLBACKS = /^Profile "deep" renamed to "deeper"\. The outcome of updating the profile fallbacks is unknown: .+; it was not sent again, and Profiles is reading them again\. If they still list chains for "deep", move them to "deeper" with \/gentle:profiles on Workstation\./;

  it('an unknown outcome of the fallbacks write: not sent again; read again, then the clone pin follows; the message says so', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: 'deep', repo: null }) });
    unknownFallbacks(env.fake, false);
    await press(/^deep(, repo)?$/);
    const reads = () => env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'profile_fallbacks').length;
    const before = reads();
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks', 'pins']);
    expect(reads()).toBe(before + 1);
    expect(env.fake.pins).toEqual({ local: 'deeper', repo: null });
    const text = screen.getByText(UNKNOWN_FALLBACKS).props.children as string;
    expect(text.endsWith(' on Workstation. Updated the clone pin.')).toBe(true);
  });

  it('an unknown outcome of the fallbacks write that can’t be read again: neither it nor the clone pin is sent; the message says the pin still names the old profile', async () => {
    const env = await open({ prepare: (fake) => (fake.pins = { local: 'deep', repo: null }) });
    unknownFallbacks(env.fake, true);
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(env.configWrites().map((w) => w.params.store)).toEqual(['profiles', 'profile_fallbacks']);
    expect(env.fake.pins).toEqual({ local: 'deep', repo: null });
    const text = screen.getByText(UNKNOWN_FALLBACKS).props.children as string;
    expect(text.endsWith(' on Workstation. The clone pin was not updated: Wait: the outcome of the last change is unknown, and the profile_fallbacks store must be read again first. Nothing was written. It still names "deep"; select "deeper" and use Use in this repo.')).toBe(true);
  });

  it('refused before anything is written when the profile has chains and the fallbacks can’t be carried back', async () => {
    const env = await open({
      prepare: (fake) => fake.setRaw('profile_fallbacks', '{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"deep":{"orchestrator":["a/b"]}},"retries":12345678901234567890}'),
    });
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(screen.getByText('Profile "deep" has fallback chains, and the profile fallbacks store can’t be written back from here: the number 12345678901234567890 at retries would not come back as read. Rename it on the desktop or with /gentle:profiles.')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });

  it('refused while the repository pins can’t be read (the clone pin may name it)', async () => {
    const env = await open({ prepare: (fake) => (fake.readFailures.pins = { code: 'config_unavailable', message: 'git is busy' }) });
    await press(/^deep(, repo)?$/);
    await rename('deeper', 'deep');
    expect(screen.getByText('Rename waits until the repository pins can be read: the clone pin follows a renamed profile, and Profiles can’t tell whether it names "deep".')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });

  it('off on a store this app can’t carry back unchanged', async () => {
    const env = await open({ prepare: (fake) => fake.setRaw('profiles', '{"kind":"gentle-pi.agent_model_profiles","version":1,"active":"balanced","profiles":{"balanced":{},"deep":{}},"teamNotes":{"id":12345678901234567890}}') });
    expect(disabled('Rename')).toBe(true);
    expect(disabled('Import a profile…')).toBe(true);
    expect(env.writes()).toEqual([]);
  });
});

const EXPORT_BALANCED =
  '{\n  "kind": "gentle-pi.agent_model_profile",\n  "version": 1,\n  "name": "balanced",\n  "config": {\n    "orchestrator": {\n      "model": "claude-sonnet-4-5",\n      "thinking": "medium"\n    },\n    "scout": {\n      "model": "claude-haiku-4-5"\n    },\n    "future-agent": {\n      "model": "openai/gpt-5",\n      "thinking": "high"\n    }\n  }\n}\n';

describe('Export (actions.rs export_saved), to the clipboard or the share sheet', () => {
  it('shows the desktop’s export content; Copy puts exactly it on the clipboard; nothing is written', async () => {
    const env = await open();
    await press('Export this profile…');
    expect(screen.getByLabelText('Export of "balanced"').props.children).toBe(EXPORT_BALANCED);
    await pressIn('Export this profile… sheet', 'Copy');
    expect(Clipboard.setStringAsync).toHaveBeenCalledTimes(1);
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(EXPORT_BALANCED);
    expect(screen.getByText('Exported "balanced" to the clipboard.')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });

  it('Share hands exactly the same content to the system share sheet', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await open();
    await press('Export this profile…');
    await pressIn('Export this profile… sheet', 'Share…');
    expect(share).toHaveBeenCalledWith({ message: EXPORT_BALANCED, title: 'profiles.export.json' });
    expect(screen.getByText('Handed "balanced" to the share sheet.')).toBeTruthy();
    share.mockRestore();
  });

  it('never carries the workflow, other profiles or other store keys', async () => {
    await open();
    await press(/^deep(, repo)?$/);
    await press('Export this profile…');
    const text = String(screen.getByLabelText('Export of "deep"').props.children);
    expect(JSON.parse(text)).toEqual({ kind: 'gentle-pi.agent_model_profile', version: 1, name: 'deep', config: { orchestrator: { model: 'claude-opus-4-1', thinking: 'high' } } });
    expect(text).not.toMatch(/workflow|teamNotes|balanced|active/);
  });

  it('saves unsaved edits first (one set_config), then exports what was saved', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('Export this profile…');
    expect(env.configWrites()).toHaveLength(1);
    expect(String(screen.getByLabelText('Export of "balanced"').props.children)).toContain('"thinking": "high"');
  });
});

const exportOf = (name: string, config: Rec) => JSON.stringify({ kind: 'gentle-pi.agent_model_profile', version: 1, name, config }, null, 2);
const NIGHT = exportOf('night', { orchestrator: { model: 'openai/gpt-5', effort: 'low' }, scout: 'anthropic/claude-haiku-4-5', 'bad name!': { model: 'x/y' } });

const startImport = async (text: string) => {
  await press('Import a profile…');
  await type('Profile export (JSON)', text);
  await pressIn('Import a profile… sheet', 'Import');
};

describe('Import (actions.rs import_profile, add_import), pasted', () => {
  it('Paste reads the clipboard into the field; the preview says what changes; Cancel writes nothing; Import writes once', async () => {
    jest.mocked(Clipboard.getStringAsync).mockResolvedValue(NIGHT);
    const env = await open();
    await press('Import a profile…');
    await pressIn('Import a profile… sheet', 'Paste');
    expect(screen.getByLabelText('Profile export (JSON)').props.value).toBe(NIGHT);
    await pressIn('Import a profile… sheet', 'Import');
    expect(screen.getByText('Import profile?')).toBeTruthy();
    expect(screen.getByText('Adds profile "night" to profiles.json.\nIts routing has 2 routes.\norchestrator: openai/gpt-5 · low\nscout: anthropic/claude-haiku-4-5\nLeft out invalid entries: bad name!.')).toBeTruthy();
    await pressIn('Import profile? sheet', 'Cancel');
    expect(env.writes()).toEqual([]);

    await startImport(NIGHT);
    const before = env.fake.profiles;
    await pressIn('Import profile? sheet', 'Import');
    expect(env.configWrites()).toHaveLength(1);
    const data = env.configWrites()[0].params.data as Rec;
    expect(JSON.stringify(data)).toBe(JSON.stringify({ ...before, profiles: { ...(before.profiles as Rec), night: { orchestrator: { model: 'openai/gpt-5', thinking: 'low' }, scout: { model: 'anthropic/claude-haiku-4-5' } } } }));
    expect(screen.getByText('Imported "night" (2 routes). Left out invalid entries:bad name!.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'night' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('an existing name asks with the desktop’s words, then replaces its routing in place, keeping its workflow', async () => {
    const env = await open();
    await startImport(exportOf('deep', { scout: { model: 'a/b' } }));
    expect(screen.getByText('Replace profile?')).toBeTruthy();
    expect(screen.getByText('Profile "deep" already exists. Replace its routing with the import?\nIts routing has 1 route.\nscout: a/b')).toBeTruthy();
    await pressIn('Replace profile? sheet', 'Replace');
    expect(env.configWrites()).toHaveLength(1);
    expect(Object.keys(env.fake.profiles.profiles as Rec)).toEqual(['balanced', 'deep', 'fast']);
    expect((env.fake.profiles.profiles as Rec).deep).toEqual({ scout: { model: 'a/b' } });
    expect(env.fake.profiles.workflow).toEqual({ deep: { orchestratorMode: 'full-delegation' } });
    expect(screen.getByText('Imported "deep" (1 route).')).toBeTruthy();
  });

  it.each([
    ['not JSON', 'hello', 'The pasted text is not a profile export (gentle-pi.agent_model_profile).'],
    ['a profiles.json', '{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{}}', 'The pasted text is not a profile export (gentle-pi.agent_model_profile).'],
    ['version 2', exportOf('night', {}).replace('"version": 1', '"version": 2'), 'The pasted text is not a profile export (gentle-pi.agent_model_profile).'],
    ['a bad name', exportOf('-x', {}), 'The pasted text is not a profile export (gentle-pi.agent_model_profile).'],
    ['an unsafe number', exportOf('night', {}).replace('"version": 1,', '"version": 1, "id": 12345678901234567890,'), 'Profile not imported: the number 12345678901234567890 at id would not come back as read through this app. Import it on the desktop or with /gentle:profiles import.'],
    ['an agent named with digits', exportOf('night', { '7': { model: 'a/b' } }), 'Profile not imported: the key "7" at config would not come back as read through this app. Import it on the desktop or with /gentle:profiles import.'],
    ['a name of digits', exportOf('42', {}), 'Profile not imported: Profile name "42" is made only of digits, and this app would move it to the front of the file, so it can\'t be added from here. Use another name, or add it on the desktop or in a terminal with /gentle:profiles.'],
  ])('%s: refused with the reason, nothing written', async (_what, text, why) => {
    const env = await open();
    await startImport(text);
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryByText('Import profile?')).toBeNull();
    expect(env.writes()).toEqual([]);
  });

  it('an unknown outcome says so and reads the store again; one set_config', async () => {
    const env = await open();
    await startImport(NIGHT);
    env.fake.configAnswer = { surprise: true };
    await pressIn('Import profile? sheet', 'Import');
    expect(screen.getByText(/^The outcome is unknown: .+\. Gentle Shell may or may not have written the profiles store\./)).toBeTruthy();
    expect(screen.queryByText(/^Imported/)).toBeNull();
    expect(env.configWrites()).toHaveLength(1);
  });

  it('a refused write says why and changes nothing', async () => {
    const env = await open();
    await startImport(NIGHT);
    const before = JSON.stringify(env.fake.profiles);
    env.fake.configFailure = { code: 'write_failed', message: 'disk full' };
    await pressIn('Import profile? sheet', 'Import');
    expect(screen.getByText('Not saved: disk full')).toBeTruthy();
    expect(JSON.stringify(env.fake.profiles)).toBe(before);
  });

  it('with unsaved edits, saves them first (one set_config), then asks for the text', async () => {
    const env = await open();
    await editEffort('orchestrator', 'medium', 'high');
    await press('Import a profile…');
    expect(env.configWrites()).toHaveLength(1);
    expect(screen.getByLabelText('Profile export (JSON)')).toBeTruthy();
  });
});
