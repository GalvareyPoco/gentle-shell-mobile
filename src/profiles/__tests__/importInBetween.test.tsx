import { screen } from '@testing-library/react-native';

import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { exportOf, NIGHT, openEditor, pressAtOnce, pressIn, typeIn, type Rec } from '../../testing/profiles/editor';

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const THEIRS = { scout: { model: 'a/b' } };
const REPLACE = 'Profile "night" already exists. Replace its routing with the import?\nIts routing has 1 route.\norchestrator: openai/gpt-5 · low';

async function askedBeforeItCame() {
  const env = await openEditor({ selected: 'fast' });
  const night = () => (env.fake.profiles.profiles as Rec).night;
  env.hold((r) => r.method === 'get_config' && r.params.store === 'profiles');
  await pressAtOnce('Make default', 'Import a profile…');
  await typeIn('Profile export (JSON)', exportOf('night', NIGHT));
  await pressIn('Import a profile…', 'Import');
  expect(screen.getByText('Import profile?')).toBeTruthy();
  env.fake.externalEdit('profiles', () => ((env.fake.profiles.profiles as Rec).night = THEIRS));
  await env.release();
  expect(screen.getByText('Import profile?')).toBeTruthy();
  await pressIn('Import profile?', 'Import');
  const stores = () => env.writes().filter((w) => w.method === 'set_config');
  return { env, night, stores };
}

describe('Import, a profile of that name read while its question is open', () => {
  it('asks again, now to replace it, writing nothing; Cancel leaves theirs', async () => {
    const { night, stores } = await askedBeforeItCame();
    expect(stores()).toEqual([]);
    expect(night()).toEqual(THEIRS);
    expect(screen.getByText('Replace profile?')).toBeTruthy();
    expect(screen.getByText(REPLACE)).toBeTruthy();
    await pressIn('Replace profile?', 'Cancel');
    expect(screen.queryByText('Replace profile?')).toBeNull();
    expect(stores()).toEqual([]);
    expect(night()).toEqual(THEIRS);
  });

  it('Replace, once warned, writes it over theirs with the revision read', async () => {
    const { env, night, stores } = await askedBeforeItCame();
    await pressIn('Replace profile?', 'Replace');
    expect(stores()).toHaveLength(1);
    expect(stores()[0].params.expectedRevision).toBe('w-profiles-global-3');
    expect(night()).toEqual(NIGHT);
    expect(env.fake.profiles.active).toBe('fast');
    expect(screen.getByText('Imported "night" (1 route).')).toBeTruthy();
  });
});
