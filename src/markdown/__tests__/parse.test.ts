import { parseIncremental, parseInline, parseMarkdown, safeUrl, tableCells, type Inline, type MdBlock } from '../parse';

const t = (text: string): Inline => ({ type: 'text', text });

describe('parseInline', () => {
  it('reads bold, italic, strikethrough and inline code', () => {
    expect(parseInline('a **b** _c_ *d* ~~e~~ `f`')).toEqual([
      t('a '),
      { type: 'strong', children: [t('b')] },
      t(' '),
      { type: 'em', children: [t('c')] },
      t(' '),
      { type: 'em', children: [t('d')] },
      t(' '),
      { type: 'del', children: [t('e')] },
      t(' '),
      { type: 'code', text: 'f' },
    ]);
  });

  it('nests emphasis inside bold and leaves code untouched', () => {
    expect(parseInline('**a _b_**')).toEqual([{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b')] }] }]);
    expect(parseInline('`**x**`')).toEqual([{ type: 'code', text: '**x**' }]);
  });

  it('reads links, autolinks and bare urls; an unsafe link keeps only its words', () => {
    expect(parseInline('[docs](https://x.dev/a) <https://y.dev> see http://z.dev/p.')).toEqual([
      { type: 'link', url: 'https://x.dev/a', children: [t('docs')] },
      t(' '),
      { type: 'link', url: 'https://y.dev', children: [t('https://y.dev')] },
      t(' see '),
      { type: 'link', url: 'http://z.dev/p', children: [t('http://z.dev/p')] },
      t('.'),
    ]);
    expect(parseInline('[run](javascript:alert(1))')).toEqual([{ type: 'link', url: null, address: 'javascript:alert(1', children: [t('run')] }, t(')')]);
    expect(safeUrl('mailto:me@x.dev')).toBe('mailto:me@x.dev');
    expect(safeUrl('file:///etc')).toBeNull();
  });

  it('tells an image from a link', () => {
    expect(parseInline('![cat](https://x.dev/c.png)')).toEqual([{ type: 'link', url: 'https://x.dev/c.png', image: true, children: [t('cat')] }]);
  });

  it('reads an escaped mark as its character, and keeps every other backslash', () => {
    expect(parseInline('\\*a\\* \\# `\\*`')).toEqual([t('*a* # '), { type: 'code', text: '\\*' }]);
    expect(parseInline('1\\. C:\\.app \\\\srv \\d')).toEqual([t('1. C:\\.app \\\\srv \\d')]);
  });

  it('does not read snake_case words as italics', () => {
    expect(parseInline('a_b_c')).toEqual([t('a_b_c')]);
  });
});

describe('parseMarkdown', () => {
  it('reads headings at their level', () => {
    expect(parseMarkdown('# One\n### Three ###')).toEqual([
      { type: 'heading', level: 1, children: [t('One')] },
      { type: 'heading', level: 3, children: [t('Three')] },
    ]);
  });

  it('reads paragraphs, with a break where the agent broke the line', () => {
    expect(parseMarkdown('one\ntwo\n\nthree')).toEqual([
      { type: 'paragraph', children: [t('one'), { type: 'break' }, t('two')] },
      { type: 'paragraph', children: [t('three')] },
    ]);
  });

  it('reads a rule', () => {
    expect(parseMarkdown('a\n\n---\n\nb')[1]).toEqual({ type: 'rule' });
  });

  it('reads a fenced code block with its language, and an unclosed fence to the end', () => {
    expect(parseMarkdown('```TS\nconst a = 1;\n\nlet b;\n```\nafter')).toEqual([
      { type: 'code', lang: 'ts', code: 'const a = 1;\n\nlet b;' },
      { type: 'paragraph', children: [t('after')] },
    ]);
    expect(parseMarkdown('~~~\nopen')).toEqual([{ type: 'code', lang: '', code: 'open' }]);
  });

  it('reads a mermaid fence as a code block in that language', () => {
    expect(parseMarkdown('```mermaid\ngraph TD\nA-->B\n```')).toEqual([{ type: 'code', lang: 'mermaid', code: 'graph TD\nA-->B' }]);
  });

  it('reads block quotes, with blocks inside', () => {
    expect(parseMarkdown('> **Note**\n> - one\n> - two')).toEqual([
      {
        type: 'quote',
        blocks: [
          { type: 'paragraph', children: [{ type: 'strong', children: [t('Note')] }] },
          { type: 'list', ordered: false, start: 1, items: [{ task: null, blocks: [{ type: 'paragraph', children: [t('one')] }] }, { task: null, blocks: [{ type: 'paragraph', children: [t('two')] }] }] },
        ],
      },
    ]);
  });

  it('reads nested lists, numbered lists with their start, and a loose list', () => {
    const [list] = parseMarkdown('- a\n  - b\n  - c\n- d') as Extract<MdBlock, { type: 'list' }>[];
    expect(list.ordered).toBe(false);
    expect(list.items).toHaveLength(2);
    expect(list.items[0].blocks).toEqual([
      { type: 'paragraph', children: [t('a')] },
      {
        type: 'list',
        ordered: false,
        start: 1,
        items: [
          { task: null, blocks: [{ type: 'paragraph', children: [t('b')] }] },
          { task: null, blocks: [{ type: 'paragraph', children: [t('c')] }] },
        ],
      },
    ]);
    const [numbered] = parseMarkdown('3. three\n4. four') as Extract<MdBlock, { type: 'list' }>[];
    expect(numbered).toMatchObject({ ordered: true, start: 3 });
    expect(numbered.items).toHaveLength(2);
    const loose = parseMarkdown('1. a\n\n2. b');
    expect(loose).toHaveLength(1);
    expect((loose[0] as Extract<MdBlock, { type: 'list' }>).items).toHaveLength(2);
  });

  it('reads task lists, done and not done', () => {
    const [list] = parseMarkdown('- [x] ship it\n- [ ] test it') as Extract<MdBlock, { type: 'list' }>[];
    expect(list.items.map((i) => i.task)).toEqual([{ done: true }, { done: false }]);
    expect(list.items[0].blocks).toEqual([{ type: 'paragraph', children: [t('ship it')] }]);
  });

  it('reads tables with their alignment, escaped pipes and short rows', () => {
    expect(parseMarkdown('| Name | Size |\n|:-----|-----:|\n| a \\| b | 1 |\n| c |')).toEqual([
      {
        type: 'table',
        align: [null, 'right'],
        head: [[t('Name')], [t('Size')]],
        rows: [
          [[t('a | b')], [t('1')]],
          [[t('c')], []],
        ],
      },
    ]);
    expect(tableCells('| x | :-: |')).toEqual(['x', ':-:']);
    expect((parseMarkdown('|a|b|\n|:-:|-|')[0] as Extract<MdBlock, { type: 'table' }>).align).toEqual(['center', null]);
  });
});

describe('parseIncremental', () => {
  it('parses the same blocks as a full parse', () => {
    const text = '# Plan\n\nFirst `a`.\n\n- one\n- two\n\n```sh\nls\n```\n\nEnd.';
    let parsed = parseIncremental('');
    for (let i = 1; i <= text.length; i += 3) parsed = parseIncremental(text.slice(0, i), parsed);
    parsed = parseIncremental(text, parsed);
    expect(parsed.blocks).toEqual(parseMarkdown(text));
  });

  it('keeps settled blocks (===) while the text grows, and reparses only the last one', () => {
    const first = parseIncremental('# Title\n\nSome words\n\nMore');
    const next = parseIncremental('# Title\n\nSome words\n\nMore words', first);
    expect(next.blocks).toHaveLength(3);
    expect(next.blocks[0]).toBe(first.blocks[0]);
    expect(next.blocks[1]).toBe(first.blocks[1]);
    expect(next.blocks[2]).not.toBe(first.blocks[2]);
    expect(next.blocks[2]).toEqual({ type: 'paragraph', children: [t('More words')] });
  });

  it('lets an unfinished line join the block above once it is complete', () => {
    const partial = parseIncremental('- one\n-');
    const done = parseIncremental('- one\n- two', partial);
    expect(done.blocks).toEqual(parseMarkdown('- one\n- two'));
    expect(done.blocks).toHaveLength(1);
  });

  it('parses again from scratch when the text is not a continuation', () => {
    const first = parseIncremental('# A\n\nb');
    const other = parseIncremental('# C', first);
    expect(other.blocks).toEqual([{ type: 'heading', level: 1, children: [t('C')] }]);
  });
});

describe('text made to nest without end', () => {
  const depth = (value: unknown): number => (value && typeof value === 'object' ? 1 + Math.max(0, ...Object.values(value).map(depth)) : 0);

  it.each([
    ['quotes', '>'.repeat(8000)],
    ['lists', '- + '.repeat(2000)],
    ['emphasis', `${'*_'.repeat(2000)}x${'_*'.repeat(2000)}`],
    ['links', `${'**['.repeat(2000)}x${'](https://x.dev)**'.repeat(2000)}`],
  ])('keeps the rest of the %s as words', (_what, text) => {
    expect(depth(parseMarkdown(text))).toBeLessThan(100);
  });

  it('still nests what a person writes', () => {
    expect(parseMarkdown('> > - a\n> >   - **b _c_**')).toEqual([
      {
        type: 'quote',
        blocks: [
          {
            type: 'quote',
            blocks: [
              {
                type: 'list',
                ordered: false,
                start: 1,
                items: [
                  {
                    task: null,
                    blocks: [
                      { type: 'paragraph', children: [t('a')] },
                      {
                        type: 'list',
                        ordered: false,
                        start: 1,
                        items: [{ task: null, blocks: [{ type: 'paragraph', children: [{ type: 'strong', children: [t('b '), { type: 'em', children: [t('c')] }] }] }] }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });
});
