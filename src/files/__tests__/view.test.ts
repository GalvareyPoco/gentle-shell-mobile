import { utf8Encode } from '../../relay/bytes';
import { MAX_LINES, READ_LIMIT, classifyFile, formatSize, isMarkdown, sortEntries } from '../view';

const file = (bytes: Uint8Array, extra: Partial<{ len: number; truncated: boolean }> = {}) => ({
  len: extra.len ?? bytes.length,
  modified: 1765000000000,
  data: bytes,
  truncated: extra.truncated ?? false,
});

describe('classifyFile', () => {
  it('shows text as lines', () => {
    const shown = classifyFile(file(utf8Encode('one\ntwo ñ\r\nthree\n')));
    expect(shown).toEqual({ kind: 'text', text: 'one\ntwo ñ\r\nthree\n', lines: ['one', 'two ñ', 'three'], truncated: false, cutLines: false });
  });

  it('an empty file says so', () => {
    expect(classifyFile(file(new Uint8Array(0))).kind).toBe('empty');
  });

  it('a NUL byte or bytes that are not UTF-8 make it binary', () => {
    expect(classifyFile(file(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])))).toEqual({ kind: 'binary' });
    expect(classifyFile(file(new Uint8Array([0x61, 0xff, 0xfe, 0x62])))).toEqual({ kind: 'binary' });
  });

  it('a read the limit cut is text with its cut character dropped, and says it is partial', () => {
    // "aé" with é (C3 A9) cut after its first byte by the read's limit.
    const shown = classifyFile(file(new Uint8Array([0x61, 0xc3]), { len: 900_000, truncated: true }));
    expect(shown).toEqual({ kind: 'text', text: 'a', lines: ['a'], truncated: true, cutLines: false });
  });

  it('keeps at most MAX_LINES lines', () => {
    const many = Array.from({ length: MAX_LINES + 10 }, (_, i) => `line ${i}`).join('\n');
    const shown = classifyFile(file(utf8Encode(many)));
    expect(shown.kind === 'text' && shown.lines.length).toBe(MAX_LINES);
    expect(shown.kind === 'text' && shown.cutLines).toBe(true);
  });

  it('reads at most 512 KiB', () => {
    expect(READ_LIMIT).toBe(512 * 1024);
  });
});

describe('file helpers', () => {
  it('knows markdown by its extension', () => {
    expect(isMarkdown('README.md')).toBe(true);
    expect(isMarkdown('docs/guide.MARKDOWN')).toBe(true);
    expect(isMarkdown('notes.mdx')).toBe(true);
    expect(isMarkdown('main.rs')).toBe(false);
    expect(isMarkdown('md')).toBe(false);
  });

  it('formats sizes', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(1023)).toBe('1023 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('sorts folders first, then by name, case-insensitively', () => {
    const entries = [
      { name: 'b.txt', isDir: false, hidden: false, ignored: false },
      { name: 'Src', isDir: true, hidden: false, ignored: false },
      { name: 'a.txt', isDir: false, hidden: false, ignored: false },
      { name: 'docs', isDir: true, hidden: false, ignored: false },
    ];
    expect(sortEntries(entries).map((e) => e.name)).toEqual(['docs', 'Src', 'a.txt', 'b.txt']);
  });
});
