import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Linking, Platform } from 'react-native';

import { MemoryStorage } from '../../../machines/store';
import { chatWith } from '../../../testing/chatWork';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ChatWorks } from '../../chatWork';
import { Composer } from '../Composer';
import { ConversationView } from '../ConversationView';
import type { PickedImage } from '../images';

const mockFiles = new Set<string>();
const mockLeft: string[] = [];
const mockRead = jest.fn();
const mockCamera = { isDocumentScannerAvailable: true };

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-camera', () => ({
  get CameraView() {
    return mockCamera;
  },
}));
jest.mock('expo-image-picker', () => ({ __esModule: true, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn(), requestCameraPermissionsAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache' } },
  Directory: class {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    delete() {
      mockLeft.push(this.uri);
    }
  },
  File: class {
    static pickFileAsync = jest.fn();
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    async base64() {
      await mockRead();
      return 'U01BTEw=';
    }
    delete() {
      if (!mockFiles.delete(this.uri)) throw new Error('no such file');
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => {
      const context = {
        resize: () => context,
        renderAsync: async () => {
          await mockRead();
          return {
            saveAsync: async () => {
              mockFiles.add('file:///cache/ImageManipulator/reduced.jpg');
              return { uri: 'file:///cache/ImageManipulator/reduced.jpg', width: 1600, height: 1200, base64: 'UkVEVUNFRA==' };
            },
          };
        },
      };
      return context;
    },
  },
}));

const launch = ImagePicker.launchCameraAsync as jest.Mock;
const ask = ImagePicker.requestCameraPermissionsAsync as jest.Mock;
const SHOT = 'file:///cache/ImagePicker/shot.jpeg';
const REFUSED = 'Gentle Shell can’t use the camera. Allow it in the phone’s settings to take a photo.';
const field = () => screen.getByLabelText('Message to the agent');
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await pump();
};

function shoots(over: object = {}) {
  launch.mockImplementationOnce(async () => {
    mockFiles.add(SHOT);
    return { canceled: false, assets: [{ uri: SHOT, width: 4000, height: 3000, mimeType: 'image/jpeg', fileSize: 4_000_000, fileName: 'shot.jpeg', ...over }] };
  });
}

async function open() {
  const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'T', cwd: '/home/me/shop', state: 'idle', since: 1 }] });
  await pump();
  const drafts = new ChatWorks<PickedImage>({ storage: new MemoryStorage() });
  const node = <ConversationView relay={relay.client} machineId="m-1" sessionId="s-1" title="T" machineName="Workstation" chats={drafts} onBack={() => undefined} />;
  const view = await render(node);
  await pump();
  return { relay, view, node };
}
const takePhoto = async () => {
  await press('Attach');
  await press('Take a photo');
};

const os = Platform.OS;
beforeEach(() => {
  Platform.OS = 'ios';
  mockCamera.isDocumentScannerAvailable = true;
  mockFiles.clear();
  mockLeft.length = 0;
  mockRead.mockReset();
  launch.mockReset();
  ask.mockReset().mockResolvedValue({ granted: true, status: 'granted', canAskAgain: true });
});
afterEach(() => {
  Platform.OS = os;
  Object.assign(ImagePicker, { launchCameraAsync: launch });
  jest.restoreAllMocks();
});

describe('taking a photo from the clip', () => {
  it('what a closed app left behind is deleted before the first photo, never after it', async () => {
    await open();
    shoots();
    await takePhoto();
    expect(mockLeft).toEqual(['file:///cache/ImagePicker', 'file:///cache/ImageManipulator']);
    shoots();
    await takePhoto();
    expect(mockLeft).toHaveLength(2);
    expect(screen.getByLabelText('Remove image 2')).toBeTruthy();
  });

  it('the photo is a tile that can be removed, and goes with the message, reduced as a picked one', async () => {
    const { relay } = await open();
    await press('Attach');
    for (const entry of ['Take a photo', 'Attach images', 'Attach files']) expect(screen.getByLabelText(entry)).toBeTruthy();
    shoots();
    await press('Take a photo');
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images'], exif: false }));
    expect(screen.queryByLabelText('Take a photo')).toBeNull();
    await press('Remove image 1');
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
    shoots();
    await takePhoto();
    await press('Send');
    expect(relay.actions()).toEqual([{ type: 'prompt', message: '', images: [{ type: 'image', mimeType: 'image/jpeg', data: 'UkVEVUNFRA==' }] }]);
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
  });

  it('cancelling the camera does nothing', async () => {
    const { relay } = await open();
    await fireEvent.changeText(field(), 'Look');
    launch.mockResolvedValueOnce({ canceled: true, assets: null });
    await takePhoto();
    expect(launch).toHaveBeenCalledTimes(1);
    expect([screen.queryByLabelText('Remove image 1'), screen.queryByRole('alert'), screen.queryByText('Preparing what you attached…')]).toEqual([null, null, null]);
    expect([field().props.value, relay.actions()]).toEqual(['Look', []]);
  });

  it('it waits in the draft when its chat is left while it is prepared', async () => {
    const { view, node } = await open();
    let ready!: () => void;
    mockRead.mockReturnValueOnce(new Promise<void>((resolve) => (ready = resolve)));
    shoots();
    await takePhoto();
    expect(screen.getByText('Preparing what you attached…')).toBeTruthy();
    await view.unmount();
    await act(async () => ready());
    await pump();
    await render(node);
    await pump();
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
  });

  it.each([
    ['a build without the camera', () => void Object.assign(ImagePicker, { launchCameraAsync: undefined })],
    ['an iPhone or simulator without a camera', () => void (mockCamera.isDocumentScannerAvailable = false)],
    [
      'Android 9, where the library also asks for the storage permission this app blocks',
      () => {
        Platform.OS = 'android';
        jest.spyOn(Platform, 'Version', 'get').mockReturnValue(28);
      },
    ],
  ])('%s doesn’t offer it, and keeps images and files', async (_what, without) => {
    without();
    await open();
    await press('Attach');
    expect(screen.queryByLabelText('Take a photo')).toBeNull();
    expect(screen.getByLabelText('Attach images')).toBeTruthy();
    expect(screen.getByLabelText('Attach files')).toBeTruthy();
  });

  it('without a file picker the clip offers the photo and the images; with neither, it opens the images', async () => {
    const props = { work: chatWith(), disabled: false, working: false, filePicker: null, onSend: async () => undefined, onStop: async () => undefined };
    const view = await render(<Composer {...props} />);
    await press('Attach');
    expect(screen.getByLabelText('Take a photo')).toBeTruthy();
    expect(screen.queryByLabelText('Attach files')).toBeNull();
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true });
    await press('Attach images');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    mockCamera.isDocumentScannerAvailable = false;
    await view.rerender(<Composer {...props} />);
    await press('Attach images');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(2);
  });
});

describe('the camera’s permission', () => {
  it('is asked on the tap, never before, and once refused it says how to change it', async () => {
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    ask.mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false });
    await open();
    await press('Attach');
    expect(ask).not.toHaveBeenCalled();
    await press('Take a photo');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(launch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').props.children).toBe(REFUSED);
    await press('Open settings');
    expect(settings).toHaveBeenCalledTimes(1);
    shoots();
    await takePhoto();
    expect(screen.queryByText(REFUSED)).toBeNull();
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
  });
});

describe('the photo’s temporary files', () => {
  it.each([
    ['reduced', {}],
    ['small enough to go as it is', { width: 800, height: 600, fileSize: 90_000 }],
  ])('%s: none is left once it is in the message', async (_what, over) => {
    await open();
    shoots(over);
    await takePhoto();
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
    expect([...mockFiles]).toEqual([]);
  });

  it('none is left when it can’t be read, and it is said', async () => {
    await open();
    mockRead.mockRejectedValueOnce(new Error('gone'));
    shoots({ width: 800, height: 600, fileSize: 90_000 });
    await takePhoto();
    expect(screen.getByRole('alert').props.children).toBe('Couldn’t read the image.');
    expect([...mockFiles]).toEqual([]);
  });
});

describe('a camera that can’t be opened', () => {
  it('any other failure is said, and it can be tried again', async () => {
    await open();
    launch.mockRejectedValueOnce(new Error('Cannot determine currently presented view controller'));
    await takePhoto();
    expect(screen.getByRole('alert').props.children).toBe('Couldn’t open the camera.');
    await press('Attach');
    expect(screen.getByLabelText('Take a photo')).toBeTruthy();
  });

  it('an Android without a camera app says so, and stops offering it', async () => {
    Platform.OS = 'android';
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36);
    await open();
    launch.mockRejectedValueOnce(new Error("Call to function 'ExponentImagePicker.launchCameraAsync' has been rejected.\n→ Caused by: Failed to resolve activity to handle the intent of type 'null'"));
    await takePhoto();
    expect(screen.getByRole('alert').props.children).toBe('This phone has no camera app.');
    await press('Attach');
    expect(screen.queryByLabelText('Take a photo')).toBeNull();
    expect(screen.getByLabelText('Attach images')).toBeTruthy();
  });
});
