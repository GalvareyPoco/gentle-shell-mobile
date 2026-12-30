import { act, within } from '@testing-library/react-native';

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
