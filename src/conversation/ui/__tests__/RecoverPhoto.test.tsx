import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform } from 'react-native';

import { fakeRelay, pump } from '../../../testing/relayHarness';
import { appChats } from '../appChats';
import { ConversationView } from '../ConversationView';
import { photoChat, recoverPhoto, systemCamera } from '../images';
import { chatKey, NEW_CHAT } from '../../chatWork';

const mockFiles = new Map<string, number>();
const mockStored = new Map<string, string>();
const mockLog: string[] = [];
const mockRender = jest.fn();
const mockResize = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async (key: string) => mockStored.get(key) ?? null, setItem: async (key: string, value: string) => void mockStored.set(key, value) },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-camera', () => ({ CameraView: { isDocumentScannerAvailable: true } }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn(), requestCameraPermissionsAsync: async () => ({ granted: true }) }));
jest.mock('expo-file-system', () => {
  class File {
    static pickFileAsync = jest.fn();
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get size() {
      return mockFiles.get(this.uri) ?? 0;
    }
    delete() {
      if (!mockFiles.delete(this.uri)) throw new Error('no such file');
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: { uri: string }[] & string[]) {
      this.uri = parts.map((part: string | { uri: string }) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    list() {
      return [...mockFiles.keys()].filter((uri) => uri.startsWith(`${this.uri}/`)).map((uri) => new File(uri));
    }
    delete() {
      mockLog.push(`cleared ${this.uri.split('/').at(-1)}`);
      for (const { uri } of this.list()) mockFiles.delete(uri);
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } } };
});
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (uri: string) => {
      const context = {
        resize: (size: object) => (mockResize(size), context),
        renderAsync: async () => {
          await mockRender(uri);
          if (!mockFiles.has(uri)) throw new Error('no such file');
          return {
            width: 3000,
            height: 4000,
            release: () => undefined,
            saveAsync: async () => {
              mockLog.push('photo read');
              mockFiles.set('file:///cache/ImageManipulator/reduced.jpg', 9);
              return { uri: 'file:///cache/ImageManipulator/reduced.jpg', base64: 'UkVEVUNFRA==' };
            },
          };
        },
      };
      return context;
    },
  },
}));

const launch = ImagePicker.launchCameraAsync as jest.Mock;
const library = ImagePicker.launchImageLibraryAsync as jest.Mock;
const OLD = 'file:///cache/ImagePicker/old.jpeg';
const SHOT = 'file:///cache/ImagePicker/shot.jpeg';
const LOST = 'The photo you took before the app closed couldn’t be recovered. Take it again.';
const known = jest.fn((machine: string) => machine === 'box:47471');
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await pump();
};

async function open(sessionId = 's-1') {
  const relay = fakeRelay({ sessions: ['s-1', 's-2'].map((id) => ({ id, title: id, state: 'idle' as const })) });
  await pump();
  const view = await render(<ConversationView relay={relay.client} sessionId={sessionId} title="T" machineName="Box" onBack={() => undefined} />);
  await pump();
  return { relay, view };
}
async function killedWhileTaking(size: number) {
  const { view } = await open();
  launch.mockImplementationOnce(() => {
    mockFiles.set(SHOT, size);
    return new Promise(() => undefined);
  });
  await press('Attach');
  await press('Take a photo');
  expect(mockFiles.has(SHOT)).toBe(true);
  await view.unmount();
}
const recover = async () => {
  await act(() => recoverPhoto(known));
  await pump();
};

const os = Platform.OS;
let alerted: jest.SpyInstance;
beforeEach(() => {
  Platform.OS = 'android';
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36);
  alerted = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockFiles.clear();
  mockLog.length = 0;
  mockRender.mockReset();
  mockResize.mockReset();
  launch.mockReset();
  library.mockReset().mockResolvedValue({ canceled: true });
  for (const id of ['s-1', 's-2']) appChats().chat(JSON.stringify(['box:47471', id])).clear();
});
afterEach(() => {
  Platform.OS = os;
  jest.restoreAllMocks();
});

describe('the chat a photo comes back to', () => {
  const chat = { machine: 'box:47471', sessionId: 's-1' };

  it('is that of the camera, until the photo is recovered', async () => {
    await killedWhileTaking(100);
    await expect(photoChat(known)).resolves.toEqual(chat);
    await expect(photoChat(known)).resolves.toEqual(chat);
    await recover();
    await expect(photoChat(known)).resolves.toBeNull();
  });

  it('is no conversation for one taken in the Command center, for a new session or about a subagent: the photo waits in that draft', async () => {
    for (const key of [NEW_CHAT, chatKey('box:47471', 's-1', 'helper')]) {
      launch.mockImplementationOnce(() => {
        mockFiles.set(SHOT, 100);
        return new Promise(() => undefined);
      });
      void systemCamera(key)!();
      await pump();
      await expect(photoChat(known)).resolves.toBeNull();
      await recover();
      expect(alerted).not.toHaveBeenCalled();
      expect(appChats().chat(key).draft?.images).toHaveLength(1);
      appChats().chat(key).clear();
    }
  });

  it('is none without a photo, on a machine that is gone, on iOS, or with nothing taken', async () => {
    await expect(photoChat(known)).resolves.toBeNull();
    await killedWhileTaking(0);
    await expect(photoChat(known)).resolves.toBeNull();
    mockFiles.set(SHOT, 100);
    await expect(photoChat(known)).resolves.toEqual(chat);
    await expect(photoChat(() => false)).resolves.toBeNull();
    Platform.OS = 'ios';
    await expect(photoChat(known)).resolves.toBeNull();
    Platform.OS = 'android';
    await recover();
  });
});

describe('a photo taken when Android closed the app', () => {
  it('waits in the draft of its chat, reduced as any other, beside the text it had; its file is gone', async () => {
    const { view } = await open();
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'Look at this');
    await view.unmount();
    await killedWhileTaking(4_000_000);
    await recover();
    expect(mockResize).toHaveBeenCalledWith({ width: 1200, height: 1600 });
    expect([...mockFiles]).toEqual([]);
    const other = await open('s-2');
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
    await other.view.unmount();
    const { relay } = await open();
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await press('Send');
    expect(relay.actions()).toEqual([{ type: 'prompt', message: 'Look at this', images: [{ type: 'image', mimeType: 'image/jpeg', data: 'UkVEVUNFRA==' }] }]);
    expect(alerted).not.toHaveBeenCalled();
  });

  it('is looked for once: another start finds nothing to do', async () => {
    await killedWhileTaking(100);
    await recover();
    mockFiles.set(SHOT, 100);
    await recover();
    await open();
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
  });

  it('of a machine that is gone, is deleted and said once', async () => {
    await killedWhileTaking(100);
    known.mockReturnValueOnce(false);
    await recover();
    await recover();
    expect(known).toHaveBeenLastCalledWith('box:47471');
    expect(alerted.mock.calls).toEqual([[LOST]]);
    expect([...mockFiles]).toEqual([]);
    await open();
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
  });

  it('that can’t be read is deleted, and its chat says so once', async () => {
    await killedWhileTaking(100);
    mockRender.mockRejectedValueOnce(new Error('truncated'));
    await recover();
    expect([...mockFiles]).toEqual([]);
    const { view } = await open();
    expect(screen.getByRole('alert').props.children).toBe(LOST);
    await view.unmount();
    await open();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('nothing taken: the empty file goes, in silence, and images picked before it are not taken for it', async () => {
    const { view } = await open();
    await press('Attach');
    await press('Attach images');
    await view.unmount();
    mockFiles.set(OLD, 500);
    await killedWhileTaking(0);
    await recover();
    expect([...mockFiles.keys()]).toEqual([OLD]);
    await open();
    expect([screen.queryByLabelText('Remove image 1'), screen.queryByRole('alert'), alerted.mock.calls]).toEqual([null, null, []]);
  });

  it.each([
    ['cancelled', () => launch.mockResolvedValueOnce({ canceled: true })],
    ['that failed to open', () => launch.mockRejectedValueOnce(new Error('no'))],
    [
      'that gave its photo',
      () =>
        launch.mockImplementationOnce(async () => {
          mockFiles.set(SHOT, 100);
          return { canceled: false, assets: [{ uri: SHOT, width: 3000, height: 4000, mimeType: 'image/jpeg', fileSize: 100 }] };
        }),
    ],
  ])('a camera %s is forgotten', async (_what, camera) => {
    const { view } = await open();
    camera();
    await press('Attach');
    await press('Take a photo');
    await view.unmount();
    appChats().chat(JSON.stringify(['box:47471', 's-1'])).clear();
    mockFiles.set(SHOT, 100);
    await recover();
    await open();
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
  });

  it('on iOS nothing is remembered nor looked for', async () => {
    Platform.OS = 'ios';
    mockStored.clear();
    await killedWhileTaking(100);
    await recover();
    expect([...mockStored.keys()].filter((key) => key.includes('camera'))).toEqual([]);
    expect(mockFiles.has(SHOT)).toBe(true);
  });
});

describe('closed again while the photo was being recovered', () => {
  const chat = JSON.stringify(['box:47471', 's-1']);
  const KEY = 'gentle-shell-mobile/camera/v1';
  const settled = async () => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  async function start(isKnown = true, again = false) {
    const said: string[] = [];
    let draft: unknown;
    await jest.isolateModulesAsync(async () => {
      const native = jest.requireActual<typeof import('react-native')>('react-native');
      native.Platform.OS = 'android';
      native.Alert.alert = (text) => void said.push(String(text));
      const own = jest.requireActual<typeof import('../images')>('../images');
      void own.recoverPhoto(() => isKnown);
      if (again) void own.recoverPhoto(() => isKnown);
      await settled();
      draft = jest.requireActual<typeof import('../appChats')>('../appChats').appChats().chat(chat).draft;
    });
    return { said, draft };
  }
  beforeEach(() => {
    mockStored.clear();
    mockStored.set(KEY, JSON.stringify({ chat, before: [] }));
    mockFiles.set(SHOT, 100);
  });
  const killedDecoding = async () => {
    mockRender.mockReturnValueOnce(new Promise(() => undefined));
    await start();
    expect(mockRender).toHaveBeenCalledTimes(1);
    expect(mockFiles.has(SHOT)).toBe(true);
  };

  it('it isn’t decoded again: its file goes, and its chat says once that it was lost', async () => {
    await killedDecoding();
    expect(await start()).toEqual({ said: [], draft: expect.objectContaining({ images: [], notes: [LOST] }) });
    expect(mockRender).toHaveBeenCalledTimes(1);
    expect([...mockFiles]).toEqual([]);
    expect(mockStored.get(KEY)).toBe('');
    expect(await start()).toEqual({ said: [], draft: null });
  });

  it('it is said even when its file is gone already', async () => {
    await killedDecoding();
    mockFiles.clear();
    expect(await start()).toMatchObject({ draft: { notes: [LOST] } });
  });

  it('of a machine that is gone by then, the app says it once', async () => {
    await killedDecoding();
    expect(await start(false)).toEqual({ said: [LOST], draft: null });
    expect([...mockFiles]).toEqual([]);
    expect(await start(false)).toEqual({ said: [], draft: null });
  });

  it('a recovery that ends leaves no marker, read or not', async () => {
    await start();
    expect(mockStored.get(KEY)).toBe('');
    mockStored.set(KEY, JSON.stringify({ chat, before: [] }));
    mockFiles.set(SHOT, 100);
    mockRender.mockRejectedValueOnce(new Error('truncated'));
    expect(await start()).toMatchObject({ draft: { notes: [LOST] } });
    expect(mockStored.get(KEY)).toBe('');
  });

  it('the app’s screen mounted again meanwhile waits for it, and doesn’t take it for lost', async () => {
    const { draft } = await start(true, true);
    expect(draft).toMatchObject({ images: [{ data: 'UkVEVUNFRA==' }] });
    expect(draft).not.toHaveProperty('notes');
  });
});

it('at a start, what is left is cleared only after its photo was read, and the draft keeps its saved text', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.requireActual<typeof import('react-native')>('react-native').Platform.OS = 'android';
    const { pickImages, recoverPhoto: recoverFirst } = jest.requireActual<typeof import('../images')>('../images');
    const drafts = jest.requireActual<typeof import('../appChats')>('../appChats').appChats;
    const chat = JSON.stringify(['box:47471', 's-1']);
    mockStored.set('gentle-shell-mobile/camera/v1', JSON.stringify({ chat, before: [] }));
    mockStored.set('gentle-shell-mobile/drafts/v1', JSON.stringify([{ key: chat, text: 'Look', editedAt: 1 }]));
    mockFiles.set(SHOT, 100);
    mockFiles.set('file:///cache/ImageManipulator/left.jpg', 100);
    const recovered = recoverFirst(() => true);
    await pickImages();
    await recovered;
    await pickImages();
    expect(drafts().chat(chat).draft).toMatchObject({ text: 'Look', images: [{ data: 'UkVEVUNFRA==' }] });
  });
  expect(mockLog).toEqual(['photo read', 'cleared ImagePicker', 'cleared ImageManipulator']);
  expect([...mockFiles]).toEqual([]);
});
