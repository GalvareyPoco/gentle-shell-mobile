import { screen } from '@testing-library/react-native';

import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { openEditor, operation, run, type Sent } from '../../testing/profiles/editor';

jest.mock('../../ui/common', () => {
  const actual = jest.requireActual('../../ui/common');
  return { ...actual, Button: (props: { disabled?: boolean }) => actual.Button({ ...props, disabled: false }) };
});

beforeEach(() => setWindow(1000));
afterEach(() => restoreWindow());

const WHY = 'Wait: another change is still under way, so this one was not made';
const readsPins = (r: Sent) => r.method === 'get_config' && r.params.store === 'pins';

describe('a follow-up write that finds another change under way, every button enabled', () => {
  it.each([
    [
      'Rename',
      `Profile "fast" renamed to "faster". The profile fallbacks were not updated: ${WHY}. They still list chains for "fast"; move them to "faster" with /gentle:profiles on Workstation. The clone pin was not updated: ${WHY}. It still names "fast"; select "faster" and use Use in this repo.`,
    ],
    ['Delete', `Deleted "fast", but the profile fallbacks were not updated: ${WHY}. They still list chains for "fast"; remove them with /gentle:profiles on Workstation.`],
  ])('%s: is not sent, and it says why', async (name, text) => {
    const env = await openEditor({ selected: 'fast', prepare: (fake) => void (name === 'Rename' && (fake.pins = { local: 'fast', repo: null })) });
    env.hold((r) => readsPins(r) || r.method === 'clear_profile_binding');
    await run(operation(name));
    await run(operation('Clear session binding'));
    await env.release(readsPins);
    expect(screen.getByText(text)).toBeTruthy();
    expect(env.writes().map((w) => [w.method, w.params.store])).toEqual([
      ['set_config', 'profiles'],
      ['clear_profile_binding', undefined],
    ]);
    await env.release();
  });
});
