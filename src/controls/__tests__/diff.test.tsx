import { render, screen } from '@testing-library/react-native';

import { colors } from '../../theme';
import { unifiedRows } from '../diff';
import { DiffView } from '../DiffView';

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 1..2 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,3 +1,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '-- a removed line that reads like a header',
  '',
].join('\n');

describe('unifiedRows', () => {
  it('drops the header before the first hunk and classifies hunk, added, removed and context lines', () => {
    expect(unifiedRows(DIFF)).toEqual([
      { kind: 'gap', text: '@@ -1,3 +1,3 @@' },
      { kind: 'ctx', text: 'const a = 1;' },
      { kind: 'del', text: 'const b = 2;' },
      { kind: 'add', text: 'const b = 3;' },
      { kind: 'del', text: '- a removed line that reads like a header' },
    ]);
  });

  it('reads a diff without hunks line by line', () => {
    expect(unifiedRows('+new\n-old\n same')).toEqual([
      { kind: 'add', text: 'new' },
      { kind: 'del', text: 'old' },
      { kind: 'ctx', text: 'same' },
    ]);
  });
});

describe('DiffView', () => {
  it('draws added and removed lines in the theme’s colors, monospace, in a horizontal scroller', async () => {
    await render(<DiffView data={{ diff: DIFF }} />);
    const added = screen.getByLabelText('Added: const b = 3;');
    const removed = screen.getByLabelText('Removed: const b = 2;');
    const context = screen.getByLabelText('Context: const a = 1;');
    const flat = (el: { props: Record<string, unknown> }): Record<string, unknown> => Object.assign({}, ...[el.props.style].flat(3).filter(Boolean));
    expect(flat(added).color).toBe(colors.success);
    expect(flat(removed).color).toBe(colors.error);
    expect(flat(context).color).toBe(colors.muted);
    expect(flat(added).fontFamily).toBe('monospace');
    expect(screen.getByTestId('diff-scroll').props.horizontal).toBe(true);
  });

  it('says when there is no difference, and when the diff was cut short', async () => {
    await render(<DiffView data={{ diff: '', truncated: true }} />);
    expect(screen.getByText('No difference.')).toBeTruthy();
    expect(screen.getByText('The diff was cut short; see the rest on the computer.')).toBeTruthy();
  });
});
