/* eslint-disable @typescript-eslint/no-require-imports -- modules loaded after the appearance is applied, as the app's entry does */
import type { ReactElement } from 'react';
import type { TextStyle } from 'react-native';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

async function drawn(appearance: Record<string, unknown>, element: (modules: { React: typeof import('react') }) => ReactElement, text: string) {
  let style: TextStyle = {};
  await jest.isolateModulesAsync(async () => {
    const { applyAppearance, DEFAULT_APPEARANCE } = require('../../../theme/appearance') as typeof import('../../../theme/appearance');
    applyAppearance({ ...DEFAULT_APPEARANCE, ...appearance });
    // `pure`: no hooks of its own registered from inside a test.
    const { render, cleanup } = require('@testing-library/react-native/pure') as typeof import('@testing-library/react-native');
    const { StyleSheet } = require('react-native') as typeof import('react-native');
    const React = require('react') as typeof import('react');
    const view = await render(element({ React }));
    style = StyleSheet.flatten((text === 'code-body' ? view.getByTestId(text) : view.getByText(text)).props.style) as TextStyle;
    await cleanup();
  });
  return style;
}

const codeBlock = ({ React }: { React: typeof import('react') }) => {
  const { CodeBlock } = require('../../../markdown/CodeBlock') as typeof import('../../../markdown/CodeBlock');
  return React.createElement(CodeBlock, { lang: 'ts', code: 'const a = 1;' });
};

const diffStep = ({ React }: { React: typeof import('react') }) => {
  const { StepRow } = require('../StepRow') as typeof import('../StepRow');
  const item = {
    kind: 'tool' as const,
    key: 't1',
    callId: 'c1',
    name: 'edit',
    args: { path: 'a.ts' },
    status: 'failed' as const,
    output: 'no match',
    images: [],
    details: { diff: '-old line\n+new line' },
    durationMs: null,
  };
  return React.createElement(StepRow, { item });
};

const changesDiff = ({ React }: { React: typeof import('react') }) => {
  const { DiffView } = require('../../../controls/DiffView') as typeof import('../../../controls/DiffView');
  return React.createElement(DiffView, { data: { diff: '@@ -1 +1 @@\n-old line\n+new line' } });
};

describe('code text at the chosen code font size', () => {
  it('a changed file’s diff (Changes, Git): 11.5 px at the defaults, ×2 at 26 px, with the interface size, in the code font', async () => {
    const { fontChoices } = require('../../../theme/fonts') as typeof import('../../../theme/fonts');
    const family = fontChoices('code')[1];
    const plain = await drawn({}, changesDiff, '+ new line');
    expect(plain.fontSize).toBe(11.5);
    expect(plain.lineHeight).toBeCloseTo(11.5 * 1.55);
    const big = await drawn({ codeFontSize: 26, codeFont: family }, changesDiff, '+ new line');
    expect(big.fontSize).toBe(23);
    expect(big.lineHeight).toBeCloseTo(23 * 1.55);
    expect(big.fontFamily).toBe(family);
    expect((await drawn({ interfaceSize: 120 }, changesDiff, '+ new line')).fontSize).toBe(13.8);
  });

  it('a code block: 12.5 px at the defaults, ×2 at 26 px, and with the interface size', async () => {
    expect((await drawn({}, codeBlock, 'code-body')).fontSize).toBe(12.5);
    expect((await drawn({ codeFontSize: 26 }, codeBlock, 'code-body')).fontSize).toBe(25);
    expect((await drawn({ codeFontSize: 26, interfaceSize: 120 }, codeBlock, 'code-body')).fontSize).toBe(30);
  });

  it('a step’s diff and output follow it too, in the chosen code font', async () => {
    const { fontChoices } = require('../../../theme/fonts') as typeof import('../../../theme/fonts');
    const family = fontChoices('code')[1];
    const diff = await drawn({ codeFontSize: 19.5, codeFont: family }, diffStep, '+new line');
    expect(diff.fontSize).toBe(18);
    expect(diff.fontFamily).toBe(family);
    expect((await drawn({ codeFontSize: 19.5 }, diffStep, 'no match')).fontSize).toBe(18);
  });
});
