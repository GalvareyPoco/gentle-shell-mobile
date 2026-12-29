/**
 * @jest-environment node
 */
import { linesRefused } from '../testing/lint';

describe('the lint rule against comments', () => {
  const refused = (samples: string[]) => {
    const lines = linesRefused('local/no-comments', samples.map((code) => ({ file: 'src/ui/Note.ts', code: `${code}\nexport const a = 1;\n` })));
    return samples.filter((_, i) => lines[i].length > 0);
  };

  it('accepts the directives of the tools', () => {
    const directives = [
      '/// <reference types="jest" />',
      '/// <reference path="./globals.d.ts" />',
      '/* eslint-disable no-console -- the reason */',
      '/* eslint-enable no-console */',
      '// eslint-disable-next-line no-console',
      '// @ts-expect-error the reason',
      '// @ts-ignore',
      '// @ts-nocheck',
      '// @ts-check',
      '/** @jest-environment node */',
      '/**\n * @jest-environment node\n */',
      '// prettier-ignore',
    ];
    expect(refused(directives)).toEqual([]);
  }, 60_000);

  it('refuses any other comment', () => {
    const comments = [
      '// adds one',
      '/* adds one */',
      '/** Adds one. */',
      '/// adds one',
      '// see <reference types="jest" />',
      '// TODO: eslint-disable',
      '// the line below needs @ts-expect-error',
    ];
    expect(refused(comments)).toEqual(comments);
  }, 60_000);
});

describe('the lint rule against test helpers in the app', () => {
  const refused = (file: string, code: string[]) => linesRefused('local/no-test-helpers', [{ file, code: code.join('\n') }])[0];

  it('refuses src/testing and test files, however they are loaded', () => {
    expect(
      refused('src/shell/Shell.tsx', [
        "import { pump } from '../testing/relayHarness';",
        "import type { Sample } from '../testing/lint';",
        "export { setWindow } from '../testing/shell/testWindow';",
        "export * from '../testing/fakeClock';",
        "export const a = () => import('../testing/fakeClock');",
        "export const b = () => require('../testing/fakeClock');",
        "export type C = import('../testing/fakeClock').FakeClock;",
        "import './__tests__/Shell.test';",
        "import '../conversation/session.test';",
        "import { FakeTransport } from '../relay/fakeTransport';",
        "import { View } from 'react-native';",
      ]),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  }, 60_000);

  it('covers the entry of the app and the native modules', () => {
    const lines = linesRefused('local/no-test-helpers', [
      { file: 'App.tsx', code: "import './src/testing/fakeClock';" },
      { file: 'index.ts', code: "import './src/testing/fakeClock';" },
      { file: 'modules/gentle-keys/index.ts', code: "import '../../src/testing/fakeClock';" },
    ]);
    expect(lines).toEqual([[1], [1], [1]]);
  }, 60_000);

  it('leaves tests and the helpers themselves alone', () => {
    const code = "import '../testing/fakeClock';\nimport '../../testing/fakeClock';\nimport '../CommandCenter.test';";
    const files = ['src/shell/__tests__/Shell.test.tsx', 'src/conversation/session.test.ts', 'src/testing/relayHarness.ts', 'src/testing/shell/testShell.tsx'];
    expect(linesRefused('local/no-test-helpers', files.map((file) => ({ file, code })))).toEqual(files.map(() => []));
  }, 60_000);

  it('lets the app use the fakes of the demo relay, and holds them to the rule', () => {
    expect(refused('src/relay/index.ts', ["import { demoTransport } from './demo';", "import { FakeTransport } from './fakeTransport';"])).toEqual([]);
    expect(refused('src/relay/fakeTransport.ts', ["import { FakeShell } from './fakeShell';", "import { FakeClock } from '../testing/fakeClock';"])).toEqual([2]);
  }, 60_000);
});
