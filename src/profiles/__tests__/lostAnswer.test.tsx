import { screen } from '@testing-library/react-native';

import type { FakeDesktop } from '../../relay/fakeControls';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { button, editEffort, isOff, openEditor, operation, press, run, typeIn, type Editor, type Rec, type Sent } from '../../testing/profiles/editor';

beforeEach(() => setWindow(1000));
afterEach(async () => {
  resetLanguageForTest();
  await restoreWindow();
});

const FAST = { orchestrator: { model: 'claude-haiku-4-5', thinking: 'low', tier: 'fast' } };
const FAST_CHAINS = { orchestrator: ['anthropic/claude-sonnet-4-5'] };
const LOST = 'Gentle Shell’s answer was lost \\(.+[^.]\\)';
const DONE = `^${LOST}, but its profiles store shows that the change was made\\. `;
const readsProfiles = (r: Sent) => r.method === 'get_config' && r.params.store === 'profiles';

const said = (text: string | RegExp) => expect(screen.getByText(text)).toBeTruthy();
const expectSelected = (name: string) => expect(button(new RegExp(`^${name}(,|$)`)).props.accessibilityState).toMatchObject({ selected: true });
const profilesOf = (fake: FakeDesktop) => fake.profiles.profiles as Rec;
const chainsOf = (fake: FakeDesktop) => fake.fallbacks.profiles as Rec;
const stores = (env: Editor) => env.writes().map((w) => w.params.store);
const pinned = (fake: FakeDesktop) => void (fake.pins = { local: 'fast', repo: null });

const loseTheAnswer = (fake: FakeDesktop) => void (fake.configAnswer = { surprise: true });
const loseTheRequest = (fake: FakeDesktop) => {
  const serve = fake.answer.bind(fake);
  fake.answer = (session, method, params) => {
    if (method !== 'set_config') return serve(session, method, params);
    fake.answer = serve;
    return { ok: true, data: { surprise: true } };
  };
};

async function lost(name: 'Rename' | 'Delete', { edited = false, prepare, meanwhile }: { edited?: boolean; prepare?(fake: FakeDesktop): void; meanwhile?(fake: FakeDesktop): void } = {}) {
  const env = await openEditor({ selected: 'fast', prepare });
  if (edited) await editEffort('low', 'high');
  loseTheAnswer(env.fake);
  env.hold(readsProfiles);
  await run(operation(name));
  if (meanwhile) env.fake.externalEdit('profiles', () => meanwhile(env.fake));
  await env.release();
  return env;
}

describe('a rename whose answer is lost and that did land', () => {
  it('goes on with the fallbacks and the clone pin, each once, and says what happened', async () => {
    const env = await lost('Rename', { prepare: pinned });
    expect(env.since()).toEqual(['set_config profiles', 'get_config profiles', 'get_config pins', 'set_config profile_fallbacks', 'set_config pins']);
    expect(chainsOf(env.fake)).toMatchObject({ faster: FAST_CHAINS });
    expect(chainsOf(env.fake)).not.toHaveProperty('fast');
    expect(env.fake.pins).toEqual({ local: 'faster', repo: null });
    said(new RegExp(`${DONE}Profile "fast" renamed to "faster"\\. Updated the clone pin\\.$`));
    expect(screen.queryByText(/no longer in/)).toBeNull();
    expectSelected('faster');
    expect(isOff('New profile')).toBe(false);
  });

  it('keeps the unsaved edits on the new name, and the next Save writes them there', async () => {
    const env = await lost('Rename', { edited: true });
    expectSelected('faster');
    said('1 unsaved');
    expect(profilesOf(env.fake).faster).toEqual(FAST);
    await press('Save');
    expect(profilesOf(env.fake).faster).toEqual({ orchestrator: { ...FAST.orchestrator, thinking: 'high' } });
  });

  it.each<[string, (fake: FakeDesktop) => void, (fake: FakeDesktop) => void]>([
    ['Gentle Shell rewrote the store in its own form', (fake) => {
      fake.normalizing = true;
      profilesOf(fake).fast = { orchestrator: { thinking: 'low', tier: 'fast', model: 'claude-haiku-4-5', note: 'mine' }, scout: 'a/b' };
    }, () => undefined],
    ['another device added a profile and changed another one', () => undefined, (fake) => {
      profilesOf(fake).theirs = { scout: { model: 'a/b' } };
      profilesOf(fake).deep = {};
      fake.profiles.active = 'theirs';
    }],
  ])('is known to have landed although %s', async (_what, prepare, meanwhile) => {
    const env = await lost('Rename', { prepare, meanwhile });
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks']);
    said(new RegExp(`${DONE}Profile "fast" renamed to "faster"\\.$`));
  });

  it('a clone pin that names another profile by then is left alone', async () => {
    const env = await lost('Rename', {
      prepare: pinned,
      meanwhile: (fake) => fake.externalEdit('pins', () => void (fake.pins = { local: 'deep', repo: null })),
    });
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks']);
    expect(env.fake.pins.local).toBe('deep');
  });

  it('a follow-up that fails is said too', async () => {
    const env = await openEditor({ selected: 'fast' });
    env.fake.externalEdit('profile_fallbacks');
    loseTheAnswer(env.fake);
    await run(operation('Rename'));
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks']);
    said(new RegExp(`${DONE}Profile "fast" renamed to "faster"\\. The profile fallbacks were not updated: the profile fallbacks store changed in Gentle Shell since Profiles read it\\. They still list`));
  });
});

describe('a delete whose answer is lost and that did land', () => {
  it('goes on with the fallbacks and says what happened', async () => {
    const env = await lost('Delete');
    expect(env.since()).toEqual(['set_config profiles', 'get_config profiles', 'get_config pins', 'set_config profile_fallbacks']);
    expect(chainsOf(env.fake)).not.toHaveProperty('fast');
    said(new RegExp(`${DONE}Deleted "fast"\\.$`));
    expect(screen.queryByText(/no longer in/)).toBeNull();
    expectSelected('balanced');
  });

  it('is known to have landed although another device added a profile', async () => {
    const env = await lost('Delete', { meanwhile: (fake) => void (profilesOf(fake).theirs = { scout: { model: 'a/b' } }) });
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks']);
  });
});

describe('a change whose answer is lost and that did not land', () => {
  const unlanded = async (name: 'Rename' | 'Delete', edited: boolean) => {
    const env = await openEditor({ selected: 'fast', prepare: name === 'Rename' ? pinned : undefined });
    if (edited) await editEffort('low', 'high');
    loseTheRequest(env.fake);
    await run(operation(name));
    expect(stores(env)).toEqual(['profiles']);
    expect(chainsOf(env.fake)).toMatchObject({ fast: FAST_CHAINS });
    expectSelected('fast');
    return env;
  };

  it('Rename: says so, follows nothing, keeps the edits, and it can be tried again', async () => {
    const env = await unlanded('Rename', true);
    said(new RegExp(`^"fast" was not renamed: ${LOST}, and its profiles store still has it under that name\\. Your unsaved edits stay\\.$`));
    said('1 unsaved');
    await run(operation('Rename'));
    expect(stores(env)).toEqual(['profiles', 'profiles', 'profile_fallbacks', 'pins']);
    said('Profile "fast" renamed to "faster". Updated the clone pin.');
    said('1 unsaved');
  });

  it('Delete: the same', async () => {
    await unlanded('Delete', true);
    said(new RegExp(`^"fast" was not deleted: ${LOST}, and its profiles store still has it\\. Your unsaved edits stay\\.$`));
    said('1 unsaved');
  });

  it('without edits nothing is said of them', async () => {
    await unlanded('Delete', false);
    said(new RegExp(`^"fast" was not deleted: ${LOST}, and its profiles store still has it\\.$`));
  });
});

describe('a change whose answer is lost and that can’t be told from what is stored', () => {
  const RENAME = `^It can’t be known whether "fast" was renamed to "faster": ${LOST}, and its profiles store doesn’t settle it\\. The profile fallbacks and the clone pin were left as they were; check them with /gentle:profiles on Workstation\\.`;
  const DELETE = `^It can’t be known whether "fast" was deleted: ${LOST}, and its profiles store doesn’t settle it\\. The profile fallbacks were left as they were; check them with /gentle:profiles on Workstation\\.`;
  const STAY = ' Your unsaved edits stay\\.$';
  const MOVED = ' Your unsaved edits stay, now over "faster"\\.$';
  const ALONE = ' Your unsaved edits stay here, but "fast" is no longer there to save them in\\.$';
  const other = { orchestrator: { model: 'openai/gpt-5', thinking: 'low' } };

  it.each<[string, 'Rename' | 'Delete', (profiles: Rec) => void, string]>([
    ['the new one is there with something else', 'Rename', (profiles) => void (profiles.faster = other), RENAME + MOVED],
    ['neither name is there', 'Rename', (profiles) => void delete profiles.faster, RENAME + ALONE],
    ['both names are there', 'Rename', (profiles) => void (profiles.fast = FAST), RENAME + STAY],
    ['the old one is there with something else', 'Rename', (profiles) => {
      delete profiles.faster;
      profiles.fast = other;
    }, RENAME + STAY],
    ['it is there with something else', 'Delete', (profiles) => void (profiles.fast = other), DELETE + STAY],
    ['it seems to have another name', 'Delete', (profiles) => void (profiles.quick = FAST), DELETE + ALONE],
  ])('%s (%s): says so, follows nothing and keeps the edits', async (_what, name, meanwhile, text) => {
    const env = await lost(name, { edited: true, prepare: name === 'Rename' ? pinned : undefined, meanwhile: (fake) => meanwhile(profilesOf(fake)) });
    expect(stores(env)).toEqual(['profiles']);
    expect(chainsOf(env.fake)).toMatchObject({ fast: FAST_CHAINS });
    said(new RegExp(text));
    said('1 unsaved');
    if (text.includes(ALONE)) expect(screen.queryByRole('button', { name: /^fast(,|$)/ })).toBeNull();
    else expect(button('Effort for orchestrator: high')).toBeTruthy();
    expect(screen.queryByText(/edits were dropped/)).toBeNull();
  });

  it('edits left without their profile never make it again', async () => {
    const env = await lost('Rename', { edited: true, meanwhile: (fake) => void delete profilesOf(fake).faster });
    await press('Save');
    expect(stores(env)).toEqual(['profiles']);
    said(/^Not saved: /);
    said('1 unsaved');
  });
});

describe('a change whose answer is lost and whose store can’t be read back', () => {
  const unread = async (name: 'Rename' | 'Delete', edited = false) => {
    const env = await openEditor({ selected: 'fast', prepare: name === 'Rename' ? pinned : undefined });
    if (edited) await editEffort('low', 'high');
    loseTheAnswer(env.fake);
    env.fake.readFailures.profiles = { code: 'config_unavailable', message: 'disk asleep' };
    await run(operation(name));
    said(/^The outcome is unknown: .+[^.]\. Gentle Shell may or may not have written the profiles store\./);
    said(/^The profiles store could not be read again: disk asleep\./);
    expect(stores(env)).toEqual(['profiles']);
    return env;
  };

  it('Rename: the edits stay, and Read again goes on from what it reads', async () => {
    const env = await unread('Rename', true);
    said('1 unsaved');
    await press('Read again');
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks', 'pins']);
    said(new RegExp(`${DONE}Profile "fast" renamed to "faster"\\. Updated the clone pin\\.$`));
    expectSelected('faster');
    said('1 unsaved');
  });

  it('Delete: Read again goes on too, once', async () => {
    const env = await unread('Delete');
    await press('Read again');
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks']);
    said(new RegExp(`${DONE}Deleted "fast"\\.$`));
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it('a profile chosen meanwhile stays chosen', async () => {
    const env = await unread('Rename');
    await press(/^deep/);
    await press('Read again');
    expect(stores(env)).toEqual(['profiles', 'profile_fallbacks', 'pins']);
    expectSelected('deep');
  });
});

it('the profile gone when a Save’s answer is lost: what it says of the edits is that they were dropped', async () => {
  const env = await openEditor({ selected: 'fast' });
  await editEffort('low', 'high');
  loseTheAnswer(env.fake);
  env.hold(readsProfiles);
  await press('Save');
  env.fake.externalEdit('profiles', () => delete profilesOf(env.fake).fast);
  await env.release();
  said(/^The outcome is unknown: .+[^.]\. Gentle Shell may or may not have written the profiles store\.$/);
  said(/its unsaved edits were dropped\.$/);
  expect(screen.queryByText(/edits stay/)).toBeNull();
});

it('the profile gone when a Save is refused: the same', async () => {
  const env = await openEditor({ selected: 'fast' });
  await editEffort('low', 'high');
  env.fake.externalEdit('profiles', () => delete profilesOf(env.fake).fast);
  await press('Save');
  said(
    'Not saved: the profiles store changed in Gentle Shell since Profiles read it, and the profile you were editing was deleted there. Nothing was overwritten; the latest is being read now, and that profile\'s unsaved edits could not be kept.',
  );
  said(/its unsaved edits were dropped\.$/);
});

it('in Spanish', async () => {
  setLanguageForTest('es');
  const env = await openEditor({ selected: 'fast' });
  loseTheRequest(env.fake);
  await press('Renombrar');
  await typeIn('Renombrar "fast" a', 'faster');
  await press('Listo');
  said(/^No se renombró "fast": se perdió la respuesta de Gentle Shell \(.+\), y su store de perfiles todavía lo tiene con ese nombre\.$/);
});
