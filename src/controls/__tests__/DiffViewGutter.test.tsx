import { render, screen } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import { codeSize } from '../../theme';
import { DiffView } from '../DiffView';

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,3 +1,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  ' const c = 4;',
  '@@ -40,2 +40,3 @@ fn tail',
  ' keep',
  '+added',
  ' end',
  '',
].join('\n');

const gutter = (side: 'old' | 'new', row: number) => screen.getByTestId(`diff-${side}-${row}`).props.children;

describe('DiffView gutters', () => {
  it('numbers context lines on both sides, removed lines on the old one, added on the new one', async () => {
    await render(<DiffView data={{ diff: DIFF }} />);
    // Row 0 is the first hunk's head.
    expect([gutter('old', 1), gutter('new', 1)]).toEqual(['1', '1']);
    expect([gutter('old', 2), gutter('new', 2)]).toEqual(['2', '']);
    expect([gutter('old', 3), gutter('new', 3)]).toEqual(['', '2']);
    expect([gutter('old', 4), gutter('new', 4)]).toEqual(['3', '3']);
    // A later hunk starts again from its own head.
    expect([gutter('old', 6), gutter('new', 6)]).toEqual(['40', '40']);
    expect([gutter('old', 7), gutter('new', 7)]).toEqual(['', '41']);
    expect([gutter('old', 8), gutter('new', 8)]).toEqual(['41', '42']);
  });

  it('sizes both gutters from the largest line number, with room on both sides', async () => {
    const far = ['@@ -12340,2 +12340,3 @@', ' keep', '+added', ' end', ''].join('\n');
    await render(<DiffView data={{ diff: far }} />);
    expect([gutter('old', 3), gutter('new', 3)]).toEqual(['12341', '12342']);
    for (const side of ['old', 'new'] as const) {
      const style = StyleSheet.flatten(screen.getByTestId(`diff-${side}-1`).props.style) as { width: number; paddingLeft?: number; paddingRight?: number };
      expect(style.paddingLeft).toBeGreaterThanOrEqual(4);
      expect(style.paddingRight).toBeGreaterThanOrEqual(4);
      expect(style.width - (style.paddingLeft ?? 0) - (style.paddingRight ?? 0)).toBeGreaterThanOrEqual(5 * codeSize(10.5) * 0.6);
    }
  });

  it('keeps short line numbers in a narrow gutter', async () => {
    await render(<DiffView data={{ diff: DIFF }} />);
    const style = StyleSheet.flatten(screen.getByTestId('diff-old-1').props.style) as { width: number };
    expect(style.width).toBeLessThanOrEqual(36);
  });

  it('keeps reading each line by its kind and text', async () => {
    await render(<DiffView data={{ diff: DIFF }} />);
    expect(screen.getByLabelText('Added: added')).toBeTruthy();
    expect(screen.getByLabelText('Removed: const b = 2;')).toBeTruthy();
  });
});
