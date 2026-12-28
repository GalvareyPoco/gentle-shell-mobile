import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { MemoryStorage } from '../../../machines/store';
import type { RelayMessage } from '../../../relay/protocol';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ChatWorks } from '../../chatWork';
import { ConversationView } from '../ConversationView';
import type { PickedImage } from '../images';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: class {
    async base64() {
      return 'T1JJR0lOQUw=';
    }
  },
}));

const SENT = { type: 'image', mimeType: 'image/png', data: 'T1JJR0lOQUw=' };
const field = () => screen.getByLabelText('Message to the agent');
const steer = () => fireEvent.press(screen.getByLabelText('Steer the running agent'));

async function open(relay: ReturnType<typeof fakeRelay>, drafts: ChatWorks<PickedImage>) {
  const view = await render(<ConversationView relay={relay.client} machineId="m-1" sessionId="s-1" title="T" machineName="Workstation" chats={drafts} onBack={() => undefined} />);
  await pump();
  return view;
}

async function working() {
  const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'T', cwd: '/home/me/shop', state: 'idle', since: 1 }] });
  await pump();
  const drafts = new ChatWorks<PickedImage>({ storage: new MemoryStorage() });
  const view = await open(relay, drafts);
  await fireEvent.changeText(field(), 'List the files');
  await fireEvent.press(screen.getByLabelText('Send'));
  await pump();
  await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
  await pump();
  return { relay, drafts, view };
}

async function queuePhoto(text: string) {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///photo.png', width: 800, height: 600, mimeType: 'image/png', fileSize: 1000, fileName: 'photo.png' }],
  });
  await fireEvent.press(screen.getByLabelText('Attach images'));
  await pump();
  await fireEvent.changeText(field(), text);
  await steer();
  await pump();
}

describe('photos of a queued message in the composer', () => {
  it('Edit shows the photo again and sends it with the text', async () => {
    const { relay } = await working();
    await queuePhoto('look at this');
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Queued: look at this. Edit'));
    await pump();
    expect(field().props.value).toBe('look at this');
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await steer();
    await pump();
    expect(relay.actions().at(-1)).toMatchObject({ message: 'look at this', images: [SENT] });
  });

  it('says in the composer when the photos of a message from elsewhere can’t be kept', async () => {
    const { relay } = await working();
    await act(() => void relay.host.conversation('s-1').command({ type: 'steer', message: 'from the desktop' }));
    await pump();
    await fireEvent.press(screen.getByLabelText('Queued: from the desktop. Edit'));
    await pump();
    expect(field().props.value).toBe('from the desktop');
    expect(screen.getByRole('alert').props.children).toMatch(/^Some queued messages were sent from another device/);
  });

  it('text put back twice before the composer draws is all there', async () => {
    const { relay } = await working();
    for (const text of ['one', 'two', 'three']) {
      await fireEvent.changeText(field(), text);
      await steer();
      await pump();
    }
    const conn = relay.conn();
    const pass = conn.onSend!;
    conn.onSend = (message) => {
      if ((message.command as RelayMessage | undefined)?.type !== 'steer') pass(message);
    };
    await fireEvent.press(screen.getByLabelText('Queued: one. Edit'));
    await pump();
    relay.host.reachable = false;
    await act(async () => conn.drop('gone'));
    await pump();
    for (const text of ['one', 'two', 'three']) expect(field().props.value).toContain(text);
  });

  it('leaving while the queue is being taken out keeps text and photo for the next visit', async () => {
    const { relay, drafts, view } = await working();
    await queuePhoto('look at this');
    relay.conn().onSend = null;
    await fireEvent.press(screen.getByLabelText('Queued: look at this. Edit'));
    await view.unmount();
    await pump();
    expect(drafts.chat(JSON.stringify(['box:47471', 's-1'])).draft).toMatchObject({ text: 'look at this', images: [SENT] });
    await open(relay, drafts);
    expect(field().props.value).toBe('look at this');
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
    expect(screen.getByRole('alert').props.children).toMatch(/^The answer never came/);
  });
});
