// Runs in every test file, before its tests (package.json `setupFilesAfterEnv`).

// react-native-gesture-handler's mocks for its native module and host
// detector, so the generated UI's gestures run under Jest.
import 'react-native-gesture-handler/jestSetup';

import { resetForTests } from './src/state/handoff';

// Loading gesture-handler asks Worklets for its UI runtime (to install its
// bindings, on a later tick); Worklets' Jest build throws there, which
// would fail whichever suite is running. No UI runtime under Jest: none.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => undefined,
}));

// No test sees the handoffs (tapped answers, open questions, a
// hardware keyboard seen) an earlier test in the same file left.
beforeEach(() => {
  resetForTests();
});
