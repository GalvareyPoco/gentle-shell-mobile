import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { lastWebView, pageMessage } from '../../testing/webviewMock';
import { applyAppearance, DEFAULT_APPEARANCE } from '../appearance';
import { usePower } from '../power';
import { SceneBackdrop } from '../SceneBackdrop';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-battery', () => {
  throw new Error("Cannot find native module 'ExpoBattery'");
});

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

it('counts as plugged in', async () => {
  function Shows() {
    return <Text testID="power">{usePower()}</Text>;
  }
  const view = await render(<Shows />);
  await act(async () => undefined);
  expect(view.getByTestId('power').props.children).toBe('plugged');
});

it('runs the chosen pace', async () => {
  applyAppearance({ ...DEFAULT_APPEARANCE, sceneMotion: 'fluid' });
  await render(<SceneBackdrop scene="aurora" />);
  await act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));
  const calls = lastWebView().injected.filter((c) => c.startsWith('window.__gn'));
  expect(JSON.parse(/window\.__gn\((.*)\);true;$/.exec(calls[calls.length - 1])![1])).toEqual({ type: 'set', motion: 'fluid', moving: true });
});
