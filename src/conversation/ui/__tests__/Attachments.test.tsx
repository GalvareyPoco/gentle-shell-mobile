import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { MemoryStorage } from '../../../machines/store';
import type { RelayMessage } from '../../../relay/protocol';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { fakeAppState } from '../../../testing/ui/testKeyboard';
import { ChatWorks } from '../../chatWork';
import { ConversationView } from '../ConversationView';
import type { PickedImage } from '../images';

type Picked = { uri: string; name: string; size: number };
const mockPick = jest.fn();
const mockRead = jest.fn();
const mockCopies = new Map<string, Picked>();
const mockDeleted: string[] = [];
const pickedDeleted: string[] = [];
let copying: Promise<void> = Promise.resolve();

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
    delete() {
      mockDeleted.push(this.uri);
    }
    list() {
      const copy = mockCopies.get(this.uri);
      return copy ? [{ uri: `${this.uri}/${encodeURIComponent(copy.name)}`, size: copy.size }] : [];
    }
  }
  class File {
    static pickFileAsync = (options: unknown) => mockPick(options);
    uri: string;
    constructor(from: string) {
      this.uri = from;
    }
    async base64() {
      await mockRead(this.uri);
      return 'QUJD';
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } } };
});

const SESSION = { id: 's-1', title: 'T', cwd: '/home/me/shop', state: 'idle', since: 1 };
const field = () => screen.getByLabelText('Message to the agent');
const alert = () => screen.getByRole('alert').props.children;
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await pump();
};

function slow() {
  let end!: (error?: Error) => void;
  copying = new Promise((resolve, reject) => (end = (error) => (error ? reject(error) : resolve())));
  return async (error?: Error) => {
    await act(async () => end(error));
    await pump();
  };
}
function picks(...files: Picked[]) {
  const copied = copying;
  mockPick.mockResolvedValueOnce({
    canceled: false,
    result: files.map((file) => ({ uri: file.uri, size: file.size, copy: async (to: { uri: string }) => (await copied, void mockCopies.set(to.uri, file)), delete: () => void pickedDeleted.push(file.uri) })),
  });
}
const PDF: Picked = { uri: 'content://media/document/document%3A12', name: 'report.pdf', size: 2048 };

async function open(options: { refuse?: string[]; drafts?: ChatWorks<PickedImage> } = {}) {
  const relay = fakeRelay({ sessions: [SESSION], refuseCommands: options.refuse });
  await pump();
  const drafts = options.drafts ?? new ChatWorks<PickedImage>({ storage: new MemoryStorage() });
  const node = <ConversationView relay={relay.client} machineId="m-1" sessionId="s-1" title="T" machineName="Workstation" chats={drafts} onBack={() => undefined} />;
  const view = await render(node);
  await pump();
  return { relay, drafts, view, node };
}
async function attach(...files: Picked[]) {
  picks(...files);
  await press('Attach');
  await press('Attach files');
}

beforeEach(() => {
  mockPick.mockReset();
  mockRead.mockClear();
  mockCopies.clear();
  mockDeleted.length = 0;
  pickedDeleted.length = 0;
  copying = Promise.resolve();
});

describe('attaching any file', () => {
  it('the clip offers images and files; images are picked as before', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true });
    await open();
    await press('Attach');
    expect(screen.getByLabelText('Attach files')).toBeTruthy();
    await press('Attach images');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Attach files')).toBeNull();
  });

  it('shows its name, size and state before sending, then saves it and names its path', async () => {
    const { relay } = await open();
    await attach(PDF);
    expect(mockPick).toHaveBeenCalledWith({ multipleFiles: true });
    expect(screen.getByLabelText('report.pdf, 2.0 KB, Not sent yet')).toBeTruthy();
    expect([relay.host.saved, mockRead.mock.calls]).toEqual([[], []]);
    await fireEvent.changeText(field(), 'Read this');
    mockDeleted.length = 0;
    await press('Send');
    expect(relay.host.saved).toMatchObject([{ session: 's-1', name: 'report.pdf', data: 'QUJD' }]);
    expect(relay.actions().at(-1)).toEqual({ type: 'prompt', message: 'Read this\n\nAttached files:\n- /srv/uploads/s-1/1/report.pdf' });
    expect(field().props.value).toBe('');
    expect(screen.queryByLabelText(/^report.pdf, /)).toBeNull();
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(mockDeleted).toEqual([expect.stringMatching(/^file:\/\/\/cache\/attached-files\/./)]);
  });

  it('a file alone is a message, and the conversation shows its name, not the block', async () => {
    const { relay } = await open();
    await attach(PDF);
    await press('Send');
    await act(() => relay.host.conversation('s-1').playUntil('message_end'));
    await pump();
    expect(screen.getByLabelText('Attached files: report.pdf')).toBeTruthy();
    expect(screen.queryByText(/srv\/uploads/)).toBeNull();
  });

  it('one over 15 MiB is refused before it is copied or read', async () => {
    await open();
    await attach({ ...PDF, uri: 'file:///tmp/big%20one.iso', name: 'big one.iso', size: 15 * 1024 * 1024 + 1 });
    expect(alert()).toBe('big one.iso doesn’t fit: the files of a message can add up to 15 MB.');
    expect([mockCopies.size, mockRead.mock.calls.length]).toEqual([0, 0]);
    expect(screen.queryByLabelText(/^big one.iso, /)).toBeNull();
  });

  it('an older server hands it to the agent, which refuses: it asks to update, and keeps text and file', async () => {
    const { relay } = await open({ refuse: ['save_file'] });
    await attach(PDF);
    await fireEvent.changeText(field(), 'Read this');
    await press('Send');
    expect(alert()).toBe('Update Gentle Shell’s server on Workstation to send files to it.');
    expect(field().props.value).toBe('Read this');
    expect(screen.getByLabelText('report.pdf, 2.0 KB, Not saved')).toBeTruthy();
    expect(relay.actions().map((c) => c.type)).toEqual(['save_file']);
  });

  it('a message refused after its file was saved keeps both, and trying again doesn’t save it twice', async () => {
    const { relay } = await open();
    await attach(PDF);
    const conn = relay.conn();
    const pass = conn.onSend!;
    conn.onSend = (message) => {
      const command = message.command as RelayMessage | undefined;
      if (command?.type !== 'prompt') return pass(message);
      conn.deliver({ type: 'response', session: 's-1', id: message.id, record: { type: 'response', success: false, error: 'overloaded' } });
    };
    await press('Send');
    expect(alert()).toBe('overloaded');
    expect(screen.getByLabelText('report.pdf, 2.0 KB, Saved on the machine')).toBeTruthy();
    conn.onSend = pass;
    await press('Send');
    expect(relay.host.saved).toHaveLength(1);
    expect(relay.actions().at(-1)).toMatchObject({ type: 'prompt', message: 'Attached files:\n- /srv/uploads/s-1/1/report.pdf' });
  });

  it('leaving while it is saved sends nothing: text, file and why wait in the draft', async () => {
    const { relay, view, node } = await open();
    await attach(PDF);
    await fireEvent.changeText(field(), 'Read this');
    const pass = relay.conn().onSend!;
    relay.conn().onSend = (message) => ((message.command as RelayMessage | undefined)?.type === 'save_file' ? undefined : pass(message));
    await press('Send');
    expect(screen.getByLabelText('report.pdf, 2.0 KB, Sending…')).toBeTruthy();
    await view.unmount();
    await pump();
    await render(node);
    await pump();
    expect(field().props.value).toBe('Read this');
    expect(screen.getByLabelText(/^report.pdf, 2.0 KB, /)).toBeTruthy();
    expect(alert()).toBe('You left the conversation before its files were saved. Nothing was sent.');
    expect(relay.actions().filter((c) => c.type === 'prompt')).toEqual([]);
  });

  describe('while Send waits for something on its way', () => {
    afterEach(() => jest.useRealTimers());
    const SAVING = 'Saving report.pdf on the machine. A file can take up to 2 minutes.';
    const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
    const holding = async (type: string) => {
      const env = await open();
      if (type === 'save_file') await attach(PDF);
      await fireEvent.changeText(field(), 'Read this');
      const pass = env.relay.conn().onSend!;
      const held: RelayMessage[] = [];
      env.relay.conn().onSend = (message) => ((message.command as RelayMessage | undefined)?.type === type ? void held.push(message) : pass(message));
      jest.useFakeTimers();
      await press('Send');
      const release = async () => {
        env.relay.conn().onSend = pass;
        await act(async () => held.splice(0).forEach(pass));
        await pump();
      };
      return { ...env, release };
    };

    it('a file that takes long says so, and no more once it ends', async () => {
      const { release } = await holding('save_file');
      expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: true });
      expect(screen.queryByText(SAVING)).toBeNull();
      await wait(3000);
      expect(screen.getByText(SAVING)).toBeTruthy();
      await release();
      expect(screen.queryByText(SAVING)).toBeNull();
    });

    it('a message whose answer takes long says that it is being sent, in a chat opened again too', async () => {
      const { view, node, release } = await holding('prompt');
      await view.unmount();
      await render(node);
      await pump();
      await wait(3000);
      expect(screen.getByText('Sending…')).toBeTruthy();
      await release();
      expect(screen.queryByText('Sending…')).toBeNull();
    });
  });

  it('a queued message with a file reads by its name, and Edit brings it back whole', async () => {
    const { relay } = await open();
    await fireEvent.changeText(field(), 'List the files');
    await press('Send');
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();
    await attach(PDF);
    await fireEvent.changeText(field(), 'and this');
    await press('Steer the running agent');
    await press('Queued: and this · report.pdf. Edit');
    expect(field().props.value).toBe('and this\n\nAttached files:\n- /srv/uploads/s-1/1/report.pdf');
  });

  it('a ! line with files runs nothing and saves nothing; removing the file lets it go', async () => {
    const { relay } = await open();
    await attach(PDF);
    await fireEvent.changeText(field(), '!ls');
    await press('Send');
    expect(alert()).toBe('Shell commands cannot carry attachments. Remove them or drop the leading !.');
    expect([relay.actions(), relay.host.saved]).toEqual([[], []]);
    mockDeleted.length = 0;
    await press('Remove report.pdf');
    expect(screen.queryByLabelText(/^report.pdf, /)).toBeNull();
    expect(mockDeleted).toHaveLength(1);
  });

  it('after the app restarts, the draft says which files were not kept', async () => {
    const storage = new MemoryStorage();
    const { drafts, view } = await open({ drafts: new ChatWorks<PickedImage>({ storage }) });
    await attach(PDF);
    await view.unmount();
    await drafts.flush();
    await open({ drafts: new ChatWorks<PickedImage>({ storage }) });
    expect(alert()).toBe('These files were attached but not sent, and they were not kept: report.pdf. Attach them again.');
  });
});

describe('what was picked and is still being read', () => {
  const PREPARING = 'Preparing what you attached…';
  const LOG: Picked = { uri: 'content://media/document/13', name: 'build.log', size: 1024 };
  const attachImage = async () => {
    const read = copying;
    mockRead.mockImplementationOnce(() => read);
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///photo.png', width: 800, height: 600, mimeType: 'image/png', fileSize: 1000, fileName: 'photo.png' }] });
    await press('Attach');
    await press('Attach images');
  };
  const kinds: [string, () => Promise<void>, RegExp, object][] = [
    ['a file', () => attach(PDF), /^(report.pdf, 2.0 KB, .*)$/, { message: 'Read this\n\nAttached files:\n- /srv/uploads/s-1/1/report.pdf' }],
    ['an image', attachImage, /^Remove image 1$/, { message: 'Read this', images: [{ type: 'image', mimeType: 'image/png', data: 'QUJD' }] }],
  ];

  it('a copy that never ends can be cancelled: the message goes without it, and what comes later is thrown away', async () => {
    const { relay } = await open();
    const finish = slow();
    await fireEvent.changeText(field(), 'Read this');
    await attach(PDF);
    expect(screen.getByText(PREPARING)).toBeTruthy();
    await press('Cancel attaching');
    expect(screen.queryByText(PREPARING)).toBeNull();
    await press('Send');
    expect(relay.commands().filter((c) => c.type === 'prompt')).toEqual([expect.objectContaining({ message: 'Read this' })]);
    mockDeleted.length = 0;
    await act(async () => finish());
    await pump();
    expect(screen.queryByLabelText(/^report.pdf, /)).toBeNull();
    expect(mockDeleted).toHaveLength(1);
    await attach(LOG);
    expect(screen.getByLabelText(/^build.log, /)).toBeTruthy();
  });

  it.each(kinds)('%s: Send can’t be tapped until it is there, then takes it along', async (_what, pick, shown, sent) => {
    const { relay } = await open();
    const finish = slow();
    await pick();
    await fireEvent.changeText(field(), 'Read this');
    await press('Send');
    expect([relay.actions(), field().props.value]).toEqual([[], 'Read this']);
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByText(PREPARING)).toBeTruthy();
    await finish();
    expect(screen.queryByText(PREPARING)).toBeNull();
    expect(screen.getByLabelText(shown)).toBeTruthy();
    await press('Send');
    expect(relay.actions().at(-1)).toEqual({ type: 'prompt', ...sent });
  });

  it.each(kinds)('%s: ends in the draft when its chat is left', async (_what, pick, shown) => {
    const { view, node } = await open();
    const finish = slow();
    await fireEvent.changeText(field(), 'Read this');
    await pick();
    await view.unmount();
    await finish();
    await render(node);
    await pump();
    expect(field().props.value).toBe('Read this');
    expect(screen.getByLabelText(shown)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('back in the chat before it ends, Send still waits, and it shows once', async () => {
    const { view, node } = await open();
    const finish = slow();
    await fireEvent.changeText(field(), 'Read this');
    await attach(PDF);
    await view.unmount();
    await render(node);
    await pump();
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: true });
    await finish();
    expect(screen.getAllByLabelText(/^report.pdf, /)).toHaveLength(1);
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: false });
  });

  it('one that couldn’t be read after its chat was left is said on return, once', async () => {
    const { view, node } = await open();
    const finish = slow();
    await attach(PDF);
    await view.unmount();
    await finish(new Error('gone'));
    const back = await render(node);
    await pump();
    expect(alert()).toBe('Couldn’t read That file.');
    await back.unmount();
    await render(node);
    await pump();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a second pick waits for both, and each that fails is said', async () => {
    await open();
    const first = slow();
    await attach(PDF);
    const second = slow();
    await attach(LOG);
    await fireEvent.changeText(field(), 'Read this');
    await second();
    expect(screen.getByLabelText(/^build.log, /)).toBeTruthy();
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: true });
    await first(new Error('gone'));
    expect(alert()).toBe('Couldn’t read That file.');
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: false });
    const third = slow();
    await attach({ ...PDF, uri: 'file:///tmp/one.pdf' });
    const fourth = slow();
    await attach({ ...PDF, uri: 'file:///tmp/two.pdf' });
    await third(new Error('gone'));
    await fourth(new Error('gone'));
    expect(alert()).toBe('Couldn’t read one.pdf. Couldn’t read two.pdf.');
  });

  describe('two at once that don’t fit together', () => {
    const MB = 1024 * 1024;
    const A: Picked = { uri: 'file:///tmp/a.zip', name: 'a.zip', size: 9 * MB };
    const B: Picked = { uri: 'file:///tmp/b.zip', name: 'b.zip', size: 8 * MB };
    const NO_ROOM = 'b.zip doesn’t fit: the files of a message can add up to 15 MB.';
    const onlyA = () => {
      expect(screen.getAllByLabelText(/^a.zip, /)).toHaveLength(1);
      expect(screen.queryByLabelText(/^b.zip, /)).toBeNull();
      expect(alert()).toBe(NO_ROOM);
    };

    it('the one that comes last is said, and its copy deleted; what does fit still goes in', async () => {
      await open();
      const first = slow();
      await attach(A);
      const second = slow();
      await attach(B, { ...B, uri: 'file:///tmp/c.txt', name: 'c.txt', size: MB });
      await first();
      mockDeleted.length = 0;
      await second();
      onlyA();
      expect(screen.getByLabelText(/^c.txt, /)).toBeTruthy();
      expect(mockDeleted).toHaveLength(1);
    });

    it('the first in the draft of a chat that was left, the second once back in it', async () => {
      const { view, node } = await open();
      const first = slow();
      await attach(A);
      await view.unmount();
      await first();
      await render(node);
      await pump();
      const second = slow();
      await attach(B);
      await second();
      onlyA();
    });

    it('picked in one visit and the next, both end there', async () => {
      const { view, node } = await open();
      const first = slow();
      await attach(A);
      await view.unmount();
      await render(node);
      await pump();
      const second = slow();
      await attach(B);
      await first();
      await second();
      onlyA();
    });

    it('both in the draft of a chat that was left: it is said on return', async () => {
      const { view, node } = await open();
      const first = slow();
      await attach(A);
      const second = slow();
      await attach(B);
      await view.unmount();
      await first();
      mockDeleted.length = 0;
      await second();
      expect(mockDeleted).toHaveLength(1);
      await render(node);
      await pump();
      onlyA();
    });

    it('both ready in the same moment', async () => {
      await open();
      const both = slow();
      await attach(A);
      await attach(B);
      await both();
      onlyA();
    });
  });

  it('goes on with the app in the background', async () => {
    const app = fakeAppState();
    await open();
    const finish = slow();
    await fireEvent.changeText(field(), 'Read this');
    await attach(PDF);
    await app.set('background');
    await finish();
    await app.set('active');
    await pump();
    app.restore();
    expect(screen.getByLabelText(/^report.pdf, /)).toBeTruthy();
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: false });
  });
});

describe('the file the system’s picker gives', () => {
  const BIG: Picked = { uri: 'file:///tmp/app-Inbox/big.iso', name: 'big.iso', size: 15 * 1024 * 1024 + 1 };
  const COPY: Picked = { ...PDF, uri: 'file:///tmp/app-Inbox/report.pdf' };
  const was = Platform.OS;
  afterEach(() => {
    Platform.OS = was;
  });
  const pickAll = async () => {
    await open();
    await attach(COPY);
    await attach(BIG);
    const finish = slow();
    await attach({ ...COPY, uri: 'file:///tmp/app-Inbox/broken.pdf' });
    await finish(new Error('gone'));
    mockPick.mockResolvedValueOnce({ canceled: true, result: null });
    await press('Attach');
    await press('Attach files');
    expect(screen.getAllByLabelText(/^report.pdf, /)).toHaveLength(1);
  };

  it('on iOS is a copy, deleted once ours is made or couldn’t be', async () => {
    Platform.OS = 'ios';
    await pickAll();
    expect(pickedDeleted).toEqual([COPY.uri, BIG.uri, 'file:///tmp/app-Inbox/broken.pdf']);
  });

  it('on Android is the person’s own, and is never deleted', async () => {
    Platform.OS = 'android';
    await pickAll();
    expect(pickedDeleted).toEqual([]);
  });
});
