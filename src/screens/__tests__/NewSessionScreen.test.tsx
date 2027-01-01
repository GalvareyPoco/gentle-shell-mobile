import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { CenterContext, createCenter } from '../../center/context';
import { chatKey, closedKey, NEW_CHAT } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { Fleet } from '../../machines/fleet';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { put } from '../../testing/chatWork';
import { pump } from '../../testing/relayHarness';
import { NewSessionScreen } from '../NewSessionScreen';

const FOLDERS = { '/home/me': [{ name: 'shop', dir: true, repo: true }], '/home/me/shop': [] };

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function form(cwd?: string, onOpened: (...args: string[]) => void = () => undefined, onHome?: () => void) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  for (const host of ['box', 'lap']) transport.addHost(host, 47471, new FakeHost({ folders: FOLDERS }));
  const store = await MachineStore.load(new MemoryStorage());
  const box = await store.add({ name: 'Workstation', address: 'box' });
  await store.add({ name: 'Laptop', address: 'lap' });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const center = createCenter(new MemoryStorage());
  center.destination.choose({ machineId: box.id, root: cwd ?? '~', name: 'chosen' });
  await render(
    <FleetProvider fleet={fleet}>
      <CenterContext.Provider value={center}>
        <NewSessionScreen onOpened={onOpened} onHome={onHome} />
      </CenterContext.Provider>
    </FleetProvider>,
  );
  await pump();
  return { browsed: () => transport.sent('browse').map((m) => m.path) };
}

describe('the New session form', () => {
  it('starts in the folder given on its machine, and at ~ on another one picked', async () => {
    const env = await form('/home/me/shop');
    expect(env.browsed()).toEqual(['/home/me/shop']);
    expect(screen.getByLabelText('Open a session in shop')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Laptop' }));
    await pump();
    expect(env.browsed()).toEqual(['/home/me/shop', '~']);
    expect(screen.getByLabelText('Open a session in me')).toBeTruthy();
  });

  it.each(['en', 'es'] as const)('goes back to the Command center by its name, in %s', async (language) => {
    const onHome = jest.fn();
    setLanguageForTest(language);
    try {
      await form(undefined, undefined, onHome);
      await fireEvent.press(screen.getByRole('button', { name: 'Command center' }));
      expect(screen.getByText('Command center')).toBeTruthy();
      expect(onHome).toHaveBeenCalledTimes(1);
    } finally {
      resetLanguageForTest();
    }
  });

  it('keeps “Open here” in view: outside of everything that scrolls, over the gesture bar', async () => {
    await form();
    const holders: { scrolls: boolean; paddingBottom?: unknown }[] = [];
    for (let view = screen.getByLabelText('Open a session in me').parent; view; view = view.parent) {
      holders.push({ scrolls: view.type === 'RCTScrollView', ...(StyleSheet.flatten(view.props.style as object) as object) });
    }
    expect(holders.filter((one) => one.scrolls)).toEqual([]);
    expect(screen.getByLabelText('First message')).toBeTruthy();
  });

  it('starts at ~ with no folder given', async () => {
    const env = await form();
    expect(env.browsed()).toEqual(['~']);
  });

  it('has its icon and title on one line over one short line of text', async () => {
    await form();
    const head = StyleSheet.flatten(screen.getByTestId('new-session-title').props.style);
    expect(head).toMatchObject({ flexDirection: 'row', alignItems: 'center' });
    expect(screen.getByTestId('new-session-title')).toContainElement(screen.getByRole('header', { name: 'New session' }));
    expect(screen.getByText('An agent in the folder you pick. It keeps running when you leave.')).toBeTruthy();
    expect(screen.queryByText(/^v\d/)).toBeNull();
  });

  it('has the text written for a new session in the Command center, and takes it along once started', async () => {
    appChats().chat(NEW_CHAT).write('Plan the redesign');
    const opened: string[][] = [];
    await form('/home/me/shop', (...args) => opened.push(args));
    const first = screen.getByLabelText('First message');
    expect(first.props.value).toBe('Plan the redesign');
    await fireEvent.changeText(first, 'Plan it all');
    expect(appChats().chat(NEW_CHAT).draft?.text).toBe('Plan it all');
    await fireEvent.press(screen.getByLabelText('Open a session in shop'));
    await pump();
    expect(opened).toEqual([[expect.any(String), 'fake-1', '/home/me/shop', 'Plan it all']]);
    expect(appChats().chat(NEW_CHAT).draft).toBeNull();
  });

  it('takes along what was attached in the Command center to the session it starts', async () => {
    const photo = { type: 'image', mimeType: 'image/png', data: 'QUJD', uri: 'file:///p.png' } as const;
    await put(appChats().chat(NEW_CHAT), 'Plan it', [photo]);
    await form('/home/me/shop');
    await fireEvent.press(screen.getByLabelText('Open a session in shop'));
    await pump();
    expect(appChats().chat(NEW_CHAT).draft).toBeNull();
    const started = appChats().chat(chatKey('box:47471', 'fake-1'));
    expect(started.draft?.images).toEqual([photo]);
    started.clear();
  });

  it('can’t restore a closed session’s draft while the new session’s message is on its way', async () => {
    const closed = closedKey(chatKey('box:47471', 'gone'));
    const work = appChats().chat(NEW_CHAT);
    work.write('Being sent');
    const held = work.hold()!;
    appChats().chat(closed).write('Orphan');
    await form('/home/me/shop');
    const restore = () => screen.getByRole('button', { name: 'Restore' });
    expect(restore().props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => held.arrived());
    expect(restore().props.accessibilityState).not.toMatchObject({ disabled: true });
    await fireEvent.press(restore());
    expect(screen.getByLabelText('First message').props.value).toBe('Orphan');
    work.clear();
  });

  it('puts a text that comes back ahead of what is written, and keeps both', async () => {
    await form('/home/me/shop');
    const first = () => screen.getByLabelText('First message');
    await fireEvent.changeText(first(), 'Second');
    await act(async () => appChats().chat(NEW_CHAT).giveBack({ text: 'First', images: [], notes: [] }));
    expect(first().props.value).toBe('First\n\nSecond');
    await fireEvent.changeText(first(), 'First\n\nSecond!');
    expect(appChats().chat(NEW_CHAT).draft?.text).toBe('First\n\nSecond!');
    appChats().chat(NEW_CHAT).clear();
  });
});
