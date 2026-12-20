import { fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ConversationView } from '../ConversationView';
import { IMAGE_SIDE, readPickedImage } from '../images';

const mockResize = jest.fn();
const mockSave = jest.fn();
const mockManipulate = jest.fn();

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: class {
    async base64() {
      return 'T1JJR0lOQUw=';
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
  ImageManipulator: {
    manipulate: (uri: string) => {
      mockManipulate(uri);
      const context = {
        resize: (size: unknown) => {
          mockResize(size);
          return context;
        },
        renderAsync: async () => ({
          saveAsync: async (options: unknown) => {
            mockSave(options);
            return { uri: 'file:///out.jpg', width: 1600, height: 1200, base64: 'UkVTSVpFRA==' };
          },
        }),
      };
      return context;
    },
  },
}));

beforeEach(() => {
  mockResize.mockClear();
  mockSave.mockClear();
  mockManipulate.mockClear();
});

const asset = (over: Partial<ImagePicker.ImagePickerAsset>): ImagePicker.ImagePickerAsset => ({
  uri: 'file:///photo',
  width: 800,
  height: 600,
  mimeType: 'image/png',
  fileSize: 100_000,
  fileName: 'photo.png',
  ...over,
});

describe('readPickedImage', () => {
  it('redraws an image larger than 1600 px a side at most 1600 px, as JPEG at 0.85', async () => {
    expect(IMAGE_SIDE).toBe(1600);
    const image = await readPickedImage(asset({ uri: 'file:///big.png', width: 3200, height: 2400 }));
    expect(mockManipulate).toHaveBeenCalledWith('file:///big.png');
    expect(mockResize).toHaveBeenCalledWith({ width: 1600, height: 1200 });
    expect(mockSave).toHaveBeenCalledWith({ compress: 0.85, format: 'jpeg', base64: true });
    expect(image).toEqual({ type: 'image', mimeType: 'image/jpeg', data: 'UkVTSVpFRA==', uri: 'file:///out.jpg' });
  });

  it('redraws one heavier than 1.5 MB as JPEG at its size', async () => {
    const image = await readPickedImage(asset({ fileSize: 2_000_000 }));
    expect(mockResize).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith({ compress: 0.85, format: 'jpeg', base64: true });
    expect(image.mimeType).toBe('image/jpeg');
  });

  it('keeps a small PNG, JPEG, WebP or GIF with its type and bytes', async () => {
    const image = await readPickedImage(asset({ mimeType: 'image/gif', uri: 'file:///a.gif' }));
    expect(mockManipulate).not.toHaveBeenCalled();
    expect(image).toEqual({ type: 'image', mimeType: 'image/gif', data: 'T1JJR0lOQUw=', uri: 'file:///a.gif' });
  });

  it('refuses a file that is not an image', async () => {
    await expect(readPickedImage(asset({ mimeType: 'video/mp4', fileName: 'clip.mp4' }))).rejects.toThrow("clip.mp4 isn't a PNG, JPEG, WebP or GIF image.");
  });
});

describe('attaching images in the composer', () => {
  it('sends the picked images with the prompt in the shape of Pi’s prompt (attachments.rs prompt_command)', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [asset({ uri: 'file:///big.png', width: 3200, height: 2400 }), asset({ uri: 'file:///small.webp', mimeType: 'image/webp' })],
    });
    const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'x', state: 'idle' }] });
    await pump();
    await render(<ConversationView relay={relay.client} sessionId="s-1" title="x" machineName="Box" onBack={() => undefined} />);
    await pump();

    await fireEvent.press(screen.getByLabelText('Attach images'));
    await pump();
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images'], allowsMultipleSelection: true }));
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
    expect(screen.getByLabelText('Remove image 2')).toBeTruthy();

    // An image alone is something to send.
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    expect(relay.actions()).toEqual([
      {
        type: 'prompt',
        message: '',
        images: [
          { type: 'image', mimeType: 'image/jpeg', data: 'UkVTSVpFRA==' },
          { type: 'image', mimeType: 'image/webp', data: 'T1JJR0lOQUw=' },
        ],
      },
    ]);
    expect(screen.queryByLabelText('Remove image 1')).toBeNull();
  });

  it('a ! line with picked images runs nothing and keeps the composer, with the desktop’s warning (submit.rs 136-141)', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [asset({ uri: 'file:///small.webp', mimeType: 'image/webp' })] });
    const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'x', state: 'idle' }] });
    await pump();
    await render(<ConversationView relay={relay.client} sessionId="s-1" title="x" machineName="Box" onBack={() => undefined} />);
    await pump();
    await fireEvent.press(screen.getByLabelText('Attach images'));
    await pump();
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), '!ls');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    expect(relay.actions()).toEqual([]);
    expect(screen.getByRole('alert').props.children).toBe('Shell commands cannot carry attachments. Remove them or drop the leading !.');
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('!ls');
    expect(screen.getByLabelText('Remove image 1')).toBeTruthy();
  });
});
