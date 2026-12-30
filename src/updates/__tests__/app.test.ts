import { chatKey } from '../../conversation/chatWork';
import { RELEASE_CERTIFICATE } from '../appBuild';
import type { AppUpdates } from '../appUpdates';
import { RELEASE, FakeInstallerNative } from '../../testing/updates/testInstaller';

let mockNative: FakeInstallerNative;
let mockCertificate = '';
jest.mock('../../../modules/gentle-update', () => ({
  loadUpdateModule: () => Object.assign(mockNative, { installed: () => ({ version: '0.1.5', certificates: [mockCertificate], abis: ['arm64-v8a'] }) }),
}));
jest.mock('../../relay', () => ({ getTransport: () => null, isDemoTransport: () => false }));

beforeEach(() => {
  mockNative = new FakeInstallerNative();
  mockCertificate = RELEASE_CERTIFICATE;
});

function androidApp() {
  let started!: { updates: AppUpdates; chats: ReturnType<typeof import('../../conversation/ui/appChats').appChats> };
  jest.isolateModules(() => {
    jest.requireActual<typeof import('react-native')>('react-native').Platform.OS = 'android';
    const updates = jest.requireActual<typeof import('../app')>('../app').appUpdates();
    const chats = jest.requireActual<typeof import('../../conversation/ui/appChats')>('../../conversation/ui/appChats').appChats();
    started = { updates, chats };
  });
  return started;
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it('the app’s own installer waits for a message on its way in any chat, and keeps the drafts first', async () => {
  const { updates, chats } = androidApp();
  const { installer } = updates;
  void installer!.download(RELEASE);
  await settle();
  mockNative.end('done');
  await settle();
  const chat = chats.chat(chatKey('box:1', 's1'));
  chat.write('hello');
  let arrive!: () => void;
  const sending = chat.send(() => new Promise<void>((resolve) => (arrive = resolve)));
  await installer!.install(RELEASE);
  expect(installer!.stepOf(RELEASE)).toEqual({ kind: 'ready', why: 'sending' });
  expect(mockNative.calls).toHaveLength(1);
  arrive();
  await sending;
  const save = jest.spyOn(chats, 'save');
  await installer!.install(RELEASE);
  expect(save).toHaveBeenCalled();
  expect(mockNative.calls.slice(1)).toEqual(['prepare 0.1.6', 'confirm']);
});

it('a build not signed for release has no installer', () => {
  mockCertificate = 'ab'.repeat(32);
  expect(androidApp().updates.installer).toBeNull();
});
