import { Platform } from 'react-native';

import { chatKey } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { appUpdates, setAppUpdates } from '../app';
import { RELEASE_CERTIFICATE } from '../appBuild';
import { RELEASE, FakeInstallerNative } from '../../testing/updates/testInstaller';

let mockNative: FakeInstallerNative;
let mockCertificate = '';
jest.mock('../../../modules/gentle-update', () => ({
  loadUpdateModule: () => Object.assign(mockNative, { installed: () => ({ version: '0.1.5', certificates: [mockCertificate], abis: ['arm64-v8a'] }) }),
}));
jest.mock('../../relay', () => ({ getTransport: () => null, isDemoTransport: () => false }));

const os = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
  mockNative = new FakeInstallerNative();
  mockCertificate = RELEASE_CERTIFICATE;
  setAppUpdates(null);
});
afterEach(() => {
  Platform.OS = os;
  setAppUpdates(null);
});

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it('the app’s own installer waits for a message on its way in any chat, and keeps the drafts first', async () => {
  const { installer } = appUpdates();
  void installer!.download(RELEASE);
  await settle();
  mockNative.end('done');
  await settle();
  const chat = appChats().chat(chatKey('box:1', 's1'));
  chat.write('hello');
  let arrive!: () => void;
  const sending = chat.send(() => new Promise<void>((resolve) => (arrive = resolve)));
  await installer!.install(RELEASE);
  expect(installer!.stepOf(RELEASE)).toEqual({ kind: 'ready', why: 'sending' });
  expect(mockNative.calls).toHaveLength(1);
  arrive();
  await sending;
  const save = jest.spyOn(appChats(), 'save');
  await installer!.install(RELEASE);
  expect(save).toHaveBeenCalled();
  expect(mockNative.calls.slice(1)).toEqual(['prepare 0.1.6', 'confirm']);
});

it('a build not signed for release has no installer', () => {
  mockCertificate = 'ab'.repeat(32);
  expect(appUpdates().installer).toBeNull();
});
