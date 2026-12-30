import { screen } from '@testing-library/react-native';

import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { editEffort, openEditor, operation, OPERATIONS, press, run } from '../../testing/profiles/editor';

jest.mock('../../ui/common', () => {
  const actual = jest.requireActual('../../ui/common');
  return { ...actual, Button: (props: { disabled?: boolean }) => actual.Button({ ...props, disabled: false }) };
});

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const WAIT = 'Wait: the outcome of the last change is unknown, and the profiles store must be read again first. Nothing was written.';

const staleEditor = async (edited: boolean) => {
  const env = await openEditor({ selected: 'fast' });
  if (edited) await editEffort('low', 'high');
  env.fake.configAnswer = { surprise: true };
  env.fake.readFailures.profiles = { code: 'config_unavailable', message: 'disk asleep' };
  if (edited) await press('Save');
  else await run(operation('New'));
  expect(screen.getByText(/^The profiles store could not be read again: disk asleep\./)).toBeTruthy();
  const sent = env.requests().length;
  return { env, after: () => env.requests().slice(sent) };
};

describe('a store whose last outcome is unknown, every button enabled', () => {
  it.each(OPERATIONS.filter((o) => o.store !== 'pins' && o.name !== 'Clear session binding').map((o) => [o.name] as const))('%s asks nothing of Gentle Shell and says what it waits for', async (name) => {
    const { after } = await staleEditor(false);
    await run(operation(name));
    expect(screen.getByText(WAIT)).toBeTruthy();
    expect(after()).toEqual([]);
  });

  it.each(['Save', 'Make default', 'Use in this session', 'Import a profile…'])('%s with unsaved edits: the same, and they stay', async (label) => {
    const { after } = await staleEditor(true);
    await press(label);
    expect(screen.getByText(WAIT)).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(after()).toEqual([]);
  });

  it.each(['Use in this repo (this clone only)', 'Publish to repo (committed file)'])('%s, off meanwhile, does nothing even if pressed', async (label) => {
    const { after } = await staleEditor(false);
    await press(label);
    expect(screen.queryByLabelText('Publish "fast" to repo? sheet')).toBeNull();
    expect(after()).toEqual([]);
  });

  it('Clear session binding still goes: it touches no store', async () => {
    const { after } = await staleEditor(false);
    await run(operation('Clear session binding'));
    expect(after().map((r) => r.method)).toEqual(['clear_profile_binding', 'get_profile_binding']);
  });
});
