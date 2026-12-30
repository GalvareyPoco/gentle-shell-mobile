import { screen } from '@testing-library/react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { editEffort, openEditor, operation, OPERATIONS, press, pressAtOnce, pressIn, runWhile } from '../../testing/profiles/editor';

beforeEach(() => setWindow(1000));
afterEach(async () => {
  resetLanguageForTest();
  await restoreWindow();
});

const WAIT = 'Wait: another change is still under way, so this one was not made.';
const FOLLOWS = 'The orchestrator follows “fast” in this session.';

describe('a change asked while another one is under way', () => {
  it.each(OPERATIONS.map((o) => [o.name] as const))('%s: says why and sends nothing; what the first one says comes after', async (name) => {
    const env = await openEditor({ selected: 'fast' });
    env.hold((r) => r.method === 'apply_profile');
    await runWhile('Use in this session', operation(name));
    expect(screen.getByText(WAIT)).toBeTruthy();
    expect(env.writes()).toHaveLength(1);
    await env.release();
    expect(env.writes()).toHaveLength(1);
    expect(screen.queryByText(WAIT)).toBeNull();
    expect(screen.getByText(FOLLOWS)).toBeTruthy();
  });

  it('Save: the same, and the edits stay until the first one is written', async () => {
    const env = await openEditor({ selected: 'fast' });
    await editEffort('low', 'high');
    env.hold((r) => r.method === 'set_config');
    await pressAtOnce('Save', 'Save');
    expect(screen.getByText(WAIT)).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    await env.release();
    expect(env.writes()).toHaveLength(1);
    expect(screen.getByText('Saved "fast".')).toBeTruthy();
  });

  it('Apply pressed twice on Gentle Shell’s question: it goes once', async () => {
    const env = await openEditor({ selected: 'deep' });
    await press('Use in this session');
    env.hold((r) => r.method === 'apply_profile');
    await pressIn('Use “deep” in this session?', 'Apply', 2);
    expect(screen.getByText(WAIT)).toBeTruthy();
    await env.release();
    expect(env.writes()).toHaveLength(2);
    expect(screen.getByText('The orchestrator follows “deep” in this session.')).toBeTruthy();
  });

  it('the store’s creation pressed twice', async () => {
    const env = await openEditor({ prepare: (fake) => (fake.storeStatus.profiles = 'missing') });
    env.hold((r) => r.method === 'set_config');
    await press('Create the profiles store');
    await pressIn('Create the profiles store?', 'Create', 2);
    expect(screen.getByText(WAIT)).toBeTruthy();
    await env.release();
    expect(env.writes()).toHaveLength(1);
  });

  it('in Spanish', async () => {
    setLanguageForTest('es');
    const env = await openEditor({ selected: 'fast' });
    env.hold((r) => r.method === 'apply_profile');
    await pressAtOnce('Usar en esta sesión', 'Hacer predeterminado');
    expect(screen.getByText('Espera: hay otro cambio en curso, así que este no se hizo.')).toBeTruthy();
    await env.release();
    expect(env.writes()).toHaveLength(1);
  });
});
