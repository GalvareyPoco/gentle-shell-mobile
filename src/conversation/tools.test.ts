import { cardHead, commandLanguage, firstLine, languageForPath, summarize } from './tools';
import type { ToolItem } from './types';

const tool = (name: string, args: Record<string, unknown>, details: unknown = null): ToolItem => ({
  kind: 'tool',
  key: 'k',
  callId: 'c',
  name,
  args,
  status: 'done',
  output: '',
  images: [],
  details,
  durationMs: null,
});

describe('summarize (tools.rs)', () => {
  it('edit counts come from the diff', () => {
    expect(summarize('edit', { path: 'src/prompt.rs' }, { diff: ' 1 keep\n-2 old\n+2 new\n+3 more' })).toEqual({ title: 'Edit', subject: 'src/prompt.rs', added: 2, removed: 1 });
  });

  it('unknown tools use a known argument', () => {
    const s = summarize('web_search', { query: 'gpui' }, null);
    expect([s.title, s.subject]).toEqual(['Web search', 'gpui']);
  });

  it('browser cards name the op, page and target', () => {
    expect(summarize('browser', { op: 'click', tab: 'app', target: 'text/Save' }, null).subject).toBe('click app · text/Save');
    expect(summarize('browser', { op: 'tabs' }, null).subject).toBe('tabs');
  });

  it('screen cards name the op, window and what', () => {
    expect(summarize('screen', { op: 'click', window: 885, x: 36, y: 212 }, null).subject).toBe('click 885 · 36,212');
    expect(summarize('screen', { op: 'launch', command: ['npm', 'run', 'app'] }, null).subject).toBe('launch · npm run app');
  });

  it('file tools keep the whole path; write counts its lines; bash its first line', () => {
    expect(summarize('read', { path: 'src/a/b.ts' }, null).subject).toBe('src/a/b.ts');
    expect(summarize('write', { path: 'x.md', content: 'a\nb\nc' }, null)).toEqual({ title: 'Write', subject: 'x.md', added: 3, removed: null });
    expect(summarize('bash', { command: 'npm test\nnpm run lint' }, null)).toEqual({ title: 'Bash', subject: 'npm test …', added: null, removed: null });
    expect(summarize('ls', { path: '.' }, null).title).toBe('List');
  });
});

describe('first_line (text.rs)', () => {
  it('cuts at max characters with an ellipsis, and marks more lines', () => {
    expect(firstLine('abcdef', 3)).toBe('abc…');
    expect(firstLine('one\ntwo', 10)).toBe('one …');
    expect(firstLine('one', 10)).toBe('one');
  });
});

describe('the step line (view.rs card_spec)', () => {
  it('a command tool shows its description as title, its command as subject and the interpreter chip', () => {
    expect(cardHead(tool('bash', { command: 'python3 x.py', description: 'Run the script' }))).toEqual({ title: 'Run the script', subject: 'python3 x.py', chip: 'python', added: null, removed: null });
    expect(cardHead(tool('bash', { command: 'ls -la' }))).toMatchObject({ title: 'Bash', subject: 'ls -la', chip: null });
  });

  it('a file tool shows the language of its path; a subagent its agent', () => {
    expect(cardHead(tool('read', { path: 'src/main.rs' }))).toMatchObject({ title: 'Read', subject: 'src/main.rs', chip: 'rust' });
    expect(cardHead(tool('subagent_run', { agent: 'explorer', task: 'find it' }))).toMatchObject({ title: 'Subagent run', subject: 'find it', chip: 'explorer' });
  });

  it('languages and interpreters', () => {
    expect(['a.tsx', 'b.PY', 'Makefile', 'c.cpp'].map(languageForPath)).toEqual(['typescript', 'python', null, 'c++']);
    expect(['node x.js', '/usr/bin/python3 -c 1', 'ruby a.rb', 'cargo test'].map(commandLanguage)).toEqual(['javascript', 'python', 'ruby', 'bash']);
  });
});
