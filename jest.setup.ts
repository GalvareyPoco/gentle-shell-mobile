import 'react-native-gesture-handler/jestSetup';

import { resetForTests } from './src/state/handoff';

jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => undefined,
}));

beforeEach(() => {
  resetForTests();
});
