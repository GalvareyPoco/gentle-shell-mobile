import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors, palette } from '../../theme';
import { CodeBlock } from '../CodeBlock';
import { highlight } from '../highlight';
import { Markdown } from '../Markdown';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const flat = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

describe("the answers' prose (ui.rs prose_style)", () => {
  it('draws inline code in the teal on the popover mixed 14 % toward it', async () => {
    await render(<Markdown text={'Run `pnpm test` now.'} />);
    const code = flat(screen.getByText('pnpm test'));
    expect(code.color).toBe(palette.teal);
    expect(code.backgroundColor).toBe(palette.codeBacking);
    expect(code.fontFamily).toBe('monospace');
  });

  it('draws headings in champagne and list markers in info', async () => {
    await render(<Markdown text={'## Plan\n\n- one\n- two\n\n1. first'} />);
    expect(flat(screen.getByText('Plan')).color).toBe(colors.champagne);
    expect(flat(screen.getAllByText('•')[0]).color).toBe(colors.info);
    expect(flat(screen.getByText('1.')).color).toBe(colors.info);
  });
});

describe('the code card (view.rs code_block_header, ui.rs prose_code_block)', () => {
  it('heads the code with the language as a pill and a ghost Copy; lines at 1.7, radius 8, a hairline', async () => {
    await render(<CodeBlock lang="rust" code={'fn main() {}'} />);
    const pill = flat(screen.getByText('Rust'));
    expect(pill).toMatchObject({ borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 3, fontWeight: '600', backgroundColor: colors.surfaceHover });
    expect(screen.getByLabelText('Copy code')).toBeTruthy();
    expect(screen.getByText('fn main() {}')).toBeTruthy();
    const body = flat(screen.getByTestId('code-body'));
    expect((body.lineHeight as number) / (body.fontSize as number)).toBeCloseTo(1.7);
    const card = flat(screen.getByTestId('code-card'));
    expect(card).toMatchObject({ borderRadius: 8, borderWidth: 1, borderColor: colors.border });
  });

  it('colors the code with the theme file’s syntax roles', async () => {
    await render(<CodeBlock lang="ts" code={'const n = 42; // why'} />);
    expect(flat(screen.getByText('const')).color).toBe(palette.syntax.keyword);
    expect(flat(screen.getByText('42')).color).toBe(palette.syntax.number);
    expect(flat(screen.getByText('// why')).color).toBe(palette.syntax.comment);
  });

  it('leaves a language it does not know plain', () => {
    expect(highlight('x = 1', 'brainfuck')).toBeNull();
    expect(highlight('let s = "a"', 'rs')).toEqual([
      [
        { kind: 'keyword', text: 'let' },
        { kind: 'plain', text: ' s ' },
        { kind: 'operator', text: '=' },
        { kind: 'plain', text: ' ' },
        { kind: 'string', text: '"a"' },
      ],
    ]);
  });
});
