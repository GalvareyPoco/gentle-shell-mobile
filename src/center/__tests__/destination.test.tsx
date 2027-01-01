import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { NEW_CHAT } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { MemoryStorage } from '../../machines/store';
import { bench, field, home, press, s, write } from '../../testing/center/testBench';
import { pump } from '../../testing/relayHarness';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { createCenter } from '../context';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const FOLDED = 412;
const OPEN = 1300;
const FOLDERS = {
  '/home/me': [
    { name: 'docs', dir: true, repo: false },
    { name: 'shop', dir: true, repo: true },
  ],
  '/home/me/docs': [{ name: 'notes', dir: true, repo: false }],
};

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  appChats().chat(NEW_CHAT).clear();
  await restoreWindow();
});

async function shell({ width = FOLDED } = {}) {
  const storage = new MemoryStorage();
  await setWindow(width);
  const env = await bench([s('shop', 'Fix the cart', 'idle', { since: 20 }), s('docs', 'Write the docs', 'idle', { since: 10, cwd: '/home/me/docs' })]);
  stop = env.stop;
  env.host.folders = FOLDERS;
  const mounted = await mountShell(env.fleet, undefined, undefined, undefined, { kept: createCenter(storage) });
  await pump();
  const opened = () => env.transport.sent('open').map((m) => m.cwd);
  const unreadable = (...folders: string[]) => act(async () => void (env.host.unreadable = folders));
  return { ...env, ...mounted, storage, opened, unreadable };
}

const target = () => within(home()).getByTestId('center-target').props.accessibilityLabel as string;
const openForm = async () => {
  await press(within(home()).getByTestId('center-target'));
  await press(screen.getByRole('button', { name: 'Choose a folder' }));
};
const into = (folder: string) => press(screen.getByLabelText(new RegExp(`^${folder}, folder`)));
const upOne = () => press(screen.getByLabelText('Up one folder'));
const formIsIn = (folder: string) => expect(screen.getByLabelText(`Open a session in ${folder}`)).toBeTruthy();
const toCenter = () => press(screen.getAllByRole('button', { name: 'Command center' })[0]);

describe('where the next session goes', () => {
  it('before any choice is the folder of the latest session, the same in the Center’s field and in New session', async () => {
    await shell();
    expect(target()).toBe('New session in shop');
    await openForm();
    formIsIn('shop');
  });

  it('stays while nobody changes it, though another session is written to and the Center is left', async () => {
    const env = await shell();
    expect(target()).toBe('New session in shop');
    await act(async () => void env.store.open({ machineId: env.boxId, sessionId: 'docs', title: 'Write the docs' }));
    await env.change('docs', { since: Date.now() });
    await act(async () => env.store.activate(null));
    await pump();
    expect(target()).toBe('New session in shop');
  });

  it('chosen in New session holds through folding, unfolding and rotating', async () => {
    await shell({ width: OPEN });
    await openForm();
    await upOne();
    await into('docs');
    formIsIn('docs');
    for (const width of [FOLDED, OPEN, 900]) {
      await setWindow(width);
      await pump();
      formIsIn('docs');
    }
  });

  it('chosen in New session is the Center’s too, with the text written for it', async () => {
    const env = await shell();
    await openForm();
    await upOne();
    await into('docs');
    await into('notes');
    await fireEvent.changeText(screen.getByLabelText('First message'), 'Write the guide');
    await toCenter();
    expect(field().props.value).toBe('Write the guide');
    expect(target()).toBe('New session in notes');
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(env.opened()).toEqual(['/home/me/docs/notes']);
  });

  it('chosen in the Center is New session’s too', async () => {
    await shell();
    await press(within(home()).getByTestId('center-target'));
    await press(screen.getByLabelText('New session in docs'));
    await openForm();
    formIsIn('docs');
  });

  it('is there when the app starts again', async () => {
    const first = await shell();
    await openForm();
    await upOne();
    await into('docs');
    await first.madeAgain({ ...first, center: createCenter(first.storage) });
    expect(target()).toBe('New session in docs');
    await openForm();
    formIsIn('docs');
  });

  describe('when its machine can’t read it', () => {
    const SAYS = "Couldn't read the folder: no such folder";
    const chosenGone = async () => {
      const env = await shell();
      await press(within(home()).getByTestId('center-target'));
      await press(screen.getByLabelText('New session in docs'));
      await env.unreadable('/home/me/docs');
      return env;
    };

    it('is said in both, with its name, and nothing starts', async () => {
      const env = await chosenGone();
      await openForm();
      expect(screen.getByText(SAYS)).toBeTruthy();
      expect(screen.getByText('/home/me/docs')).toBeTruthy();
      await press(screen.getByRole('button', { name: 'Open here' }));
      await toCenter();
      expect(target()).toBe('New session in docs');
      expect(within(home()).getByText(SAYS)).toBeTruthy();
      await write('Write the guide');
      expect(env.opened()).toEqual([]);
      expect(field().props.value).toBe('Write the guide');
      expect(screen.getByRole('button', { name: 'Choose a folder' })).toBeTruthy();
    });

    it.each([FOLDED, OPEN])('is known in the Center before New session is opened, and another can be chosen (%s)', async (width) => {
      const env = await chosenGone();
      await env.madeAgain({ ...env, center: createCenter(env.storage) });
      await setWindow(width);
      await pump();
      await press(within(home()).getByRole('button', { name: 'Choose another folder' }));
      await press(screen.getByLabelText('New session in shop'));
      expect(target()).toBe('New session in shop');
      expect(screen.queryByText(SAYS)).toBeNull();
      await write('Fix it');
      expect(env.opened()).toEqual(['/home/me/shop']);
    });

    it('another chosen in New session is the Center’s', async () => {
      await chosenGone();
      await openForm();
      await press(screen.getByRole('button', { name: 'Choose another folder' }));
      formIsIn('me');
      await toCenter();
      expect(target()).toBe('New session in me');
      expect(screen.queryByText(SAYS)).toBeNull();
    });

    it('is no longer said once it can be read', async () => {
      const env = await chosenGone();
      await openForm();
      await env.unreadable();
      await toCenter();
      expect(screen.queryByText(SAYS)).toBeNull();
      await write('Write the guide');
      expect(env.opened()).toEqual(['/home/me/docs']);
    });
  });

  it('stays after a session starts there', async () => {
    const env = await shell();
    await press(within(home()).getByTestId('center-target'));
    await press(screen.getByLabelText('New session in docs'));
    await write('Write the guide');
    expect(env.opened()).toEqual(['/home/me/docs']);
    await env.change('shop', { since: Date.now() + 1000 });
    expect(target()).toBe('New session in docs');
  });
});
