import { act, screen, within } from '@testing-library/react-native';

import { chatKey, ChatWorks } from '../../conversation/chatWork';
import { AttachedFile } from '../../conversation/files';
import type { PickedImage } from '../../conversation/ui/images';
import { MemoryStorage } from '../../machines/store';
import { put } from '../../testing/chatWork';
import { bench, card, field, home, note, press, s } from '../../testing/center/testBench';

let mockDrafts: ChatWorks<PickedImage>;
jest.mock('../../conversation/ui/appChats', () => ({ appChats: () => mockDrafts }));
jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

it('a text whose files a restart left behind says so when it shows, and one tap sends it', async () => {
  const storage = new MemoryStorage();
  const before = new ChatWorks<PickedImage>({ storage });
  await put(before.chat(chatKey('box:47471', 'a')), 'See the report', [], [new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release: () => undefined })]);
  await before.flush();
  mockDrafts = new ChatWorks<PickedImage>({ storage });
  await mockDrafts.load();
  const env = await bench([s('a', 'Fix the form', 'working')]);
  await env.mount();
  await press(card('Fix the form'));
  expect(field().props.value).toBe('See the report');
  expect(note()).toHaveTextContent('These files were attached but not sent, and they were not kept: report.pdf. Attach them again.');
  await press(within(home()).getByRole('button', { name: 'Send' }));
  expect(env.prompts()).toEqual(['See the report']);
  await act(async () => env.stop());
});

const offered = (text: string | RegExp) => within(screen.getByTestId('draft-offer')).getByText(text);

describe('a text left for a session that closed while the app was', () => {
  const left = async () => {
    const storage = new MemoryStorage();
    const before = new ChatWorks<PickedImage>({ storage });
    before.chat(chatKey('box:47471', 'gone')).write('for the form');
    before.chat(chatKey('box:47471', 'a')).write('for a');
    await before.flush();
    mockDrafts = new ChatWorks<PickedImage>({ storage });
    return bench([s('a', 'Notes', 'working')]);
  };

  it('is offered with why as the Center opens, and the living one’s stays', async () => {
    const env = await left();
    await env.mount();
    expect(field().props.value).toBe('');
    expect(offered('for the form')).toBeTruthy();
    expect(note()).toHaveTextContent(/This session closed\./);
    expect(mockDrafts.chat(chatKey('box:47471', 'a')).draft?.text).toBe('for a');
    await act(async () => env.stop());
  });

  it('stays in its conversation while that is on screen, and is offered once the Center is', async () => {
    const env = await left();
    const { store } = await env.mount();
    mockDrafts.chat(chatKey('box:47471', 'gone')).write('for the form');
    await act(async () => store.open({ machineId: env.boxId, sessionId: 'gone', title: 'Form', cwd: '/home/me/shop' }));
    await env.change('a', { state: 'idle' });
    expect(screen.queryByTestId('home')).toBeNull();
    expect(mockDrafts.chat(chatKey('box:47471', 'gone')).draft?.text).toBe('for the form');
    await act(async () => store.activate(null));
    expect(mockDrafts.chat(chatKey('box:47471', 'gone')).draft).toBeNull();
    expect(field().props.value).toBe('');
    expect(offered(/for the form/)).toBeTruthy();
    await act(async () => env.stop());
  });
});
