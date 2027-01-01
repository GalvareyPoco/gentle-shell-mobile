import { act, render } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { AppRoot } from '../AppRoot';
import { Fleet } from '../machines/fleet';
import * as images from '../conversation/ui/images';
import { MachineStore } from '../machines/store';
import { pump } from '../testing/relayHarness';
import { setAppLocalVoice } from '../voice/local/app';

const mockUnderRoot = jest.fn();
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: () => {
    jest.requireActual('react-native-gesture-handler/lib/module/v3/detectors/useEnsureGestureHandlerRootView').useEnsureGestureHandlerRootView();
    mockUnderRoot();
    return null;
  },
}));
jest.mock('../navigation/RootNavigator', () => ({ RootNavigator: () => null }));
jest.mock('../discovery/DeepLinkAdd', () => ({ DeepLinkAdd: () => null }));
jest.mock('../ui/SandboxedHtml', () => ({ appHtmlRenderer: null }));

jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map<string, string>();
  return {
    __esModule: true,
    default: { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => void data.set(key, value) },
  };
});

afterEach(() => {
  setAppLocalVoice(undefined);
  jest.restoreAllMocks();
});

it('deletes the recordings an earlier run left, and looks at every machine again when the app comes back', async () => {
  const clean = jest.fn(async () => undefined);
  setAppLocalVoice({ recorder: { clean } } as never);
  const refresh = jest.spyOn(Fleet.prototype, 'refresh').mockResolvedValue();
  const remove = jest.fn();
  const listeners: ((state: string) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: (state: string) => void) => {
    listeners.push(listener);
    return { remove };
  }) as never);
  const app = await render(<AppRoot />);
  await pump();
  expect(clean).toHaveBeenCalledTimes(1);
  refresh.mockClear();
  await act(async () => listeners.forEach((tell) => tell('background')));
  expect(refresh).not.toHaveBeenCalled();
  await act(async () => listeners.forEach((tell) => tell('active')));
  expect(refresh).toHaveBeenCalledTimes(1);
  await app.unmount();
  expect(remove).toHaveBeenCalled();
});

it('looks once for a photo the app was closed on, knowing the machines of this phone', async () => {
  const recover = jest.spyOn(images, 'recoverPhoto').mockResolvedValue();
  jest.spyOn(MachineStore.prototype, 'machines', 'get').mockReturnValue([{ id: 'm-1', name: 'Box', host: 'box', port: 47471 }]);
  const app = await render(<AppRoot />);
  await pump();
  await app.rerender(<AppRoot />);
  expect(recover).toHaveBeenCalledTimes(1);
  const [known] = recover.mock.calls[0];
  expect([known('box:47471'), known('other:47471')]).toEqual([true, false]);
  await app.unmount();
});

it('draws the app inside the root the gesture library needs, which jest.setup.ts spares a component drawn alone', async () => {
  const app = await render(<AppRoot />);
  expect(mockUnderRoot).toHaveBeenCalled();
  await app.unmount();
});
