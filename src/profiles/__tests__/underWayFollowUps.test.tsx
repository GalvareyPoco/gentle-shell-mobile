import { screen } from '@testing-library/react-native';

import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { openEditor, operation, run, type Sent } from '../../testing/profiles/editor';

jest.mock('../../ui/common', () => {
  const actual = jest.requireActual('../../ui/common');
  return { ...actual, Button: (props: { disabled?: boolean }) => actual.Button({ ...props, disabled: false }) };
});

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const WAIT = 'Wait: another change is still under way, so this one was not made.';
const readsPins = (r: Sent) => r.method === 'get_config' && r.params.store === 'pins';

describe('a change asked between a write and its follow-ups, every button enabled', () => {
  it.each([
    ['Rename', 'Profile "fast" renamed to "faster". Updated the clone pin.', ['profiles', 'profile_fallbacks', 'pins']],
    ['Delete', 'Deleted "fast".', ['profiles', 'profile_fallbacks']],
  ])('%s: the other one is not sent and says why, and the follow-ups go', async (name, text, stores) => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => void (name === 'Rename' && (fake.pins = { local: 'fast', repo: null })) });
    env.hold((r) => readsPins(r) || r.method === 'clear_profile_binding');
    await run(operation(name));
    await run(operation('Clear session binding'));
    expect(screen.getByText(WAIT)).toBeTruthy();
    await env.release();
    expect(screen.getByText(text)).toBeTruthy();
    expect(env.writes().map((w) => [w.method, w.params.store])).toEqual(stores.map((store) => ['set_config', store]));
  });
});
