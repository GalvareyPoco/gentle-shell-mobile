import 'react-native-gesture-handler/jestSetup';

import { resetForTests } from './src/state/handoff';

jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => undefined,
}));

jest.mock('react-native-gesture-handler/lib/module/v3/detectors/useEnsureGestureHandlerRootView', () => ({
  useEnsureGestureHandlerRootView: () => undefined,
}));

beforeEach(() => {
  resetForTests();
});
