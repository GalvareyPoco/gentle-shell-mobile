import { firstLine, listedMatches, listedTitle, parseSessionList, projectName, relativeTime, rowText, switchScope, type SavedSession } from '../sessions';

const NOW = 1_766_000_000_000;
const HOUR = 3_600_000;

const entry = (over: Partial<SavedSession> = {}): SavedSession => ({ id: 'a', name: null, modified: NOW - 2 * HOUR, messageCount: 12, firstMessage: 'Fix the login', project: 'shop', current: false, ...over });

describe('parseSessionList', () => {
  it('reads a page in its camelCase wire names, dropping entries without an id', () => {
    const list = parseSessionList({
      sessions: [
        { id: 'a', name: 'Named', modified: 5, messageCount: 3, firstMessage: 'Hi', project: 'shop', current: true },
        { id: 'b', modified: 4, firstMessage: '(no messages)', project: 'unknown', current: false },
        { name: 'no id' },
      ],
      nextCursor: 'c2',
    });
    expect(list.sessions).toEqual([
      { id: 'a', name: 'Named', modified: 5, messageCount: 3, firstMessage: 'Hi', project: 'shop', current: true },
      { id: 'b', name: null, modified: 4, messageCount: null, firstMessage: '(no messages)', project: 'unknown', current: false },
    ]);
    expect(list.nextCursor).toBe('c2');
    expect(parseSessionList({ sessions: [] }).nextCursor).toBeNull();
  });
});

describe('titles and search', () => {
  it('names a session by its name, else its first message without the attached files block', () => {
    expect(listedTitle('Checkout', 'whatever')).toBe('Checkout');
    expect(listedTitle(null, 'Add retries\n\nAttached files:\n- src/pay.ts')).toBe('Add retries');
    expect(listedTitle(null, 'Attached files:\n- src/pay.ts\n- /x/notes.md')).toBe('pay.ts, notes.md');
    expect(listedTitle(null, 'line one\nline two')).toBe('line one …');
    expect(listedTitle(null, 'x'.repeat(130))).toBe(`${'x'.repeat(120)}…`);
  });

  it('cuts a first line as core text.rs does', () => {
    expect(firstLine('abc', 2)).toBe('ab…');
    expect(firstLine('abc', 3)).toBe('abc');
  });

  it('matches by name, first message or project, any case', () => {
    expect(listedMatches('', null, 'x', 'p')).toBe(true);
    expect(listedMatches('log', 'Login fix', 'x', 'p')).toBe(true);
    expect(listedMatches('retr', null, 'Add Retries', 'p')).toBe(true);
    expect(listedMatches('sho', null, 'x', 'shop')).toBe(true);
    expect(listedMatches('zzz', 'a', 'b', 'c')).toBe(false);
  });

  it('names a folder’s project by its last segment, or unknown', () => {
    expect(projectName('/home/me/shop')).toBe('shop');
    expect(projectName('/home/me/shop/')).toBe('shop');
    expect(projectName('/')).toBe('unknown');
  });
});

describe('relativeTime (en.json date.relative.*)', () => {
  it('reads as the desktop', () => {
    expect(relativeTime(NOW, NOW - 30_000)).toBe('just now');
    expect(relativeTime(NOW, NOW - 5 * 60_000)).toBe('5m ago');
    expect(relativeTime(NOW, NOW - 3 * HOUR)).toBe('3h ago');
    expect(relativeTime(NOW, NOW - 2 * 86_400_000)).toBe('2d ago');
    expect(relativeTime(NOW, NOW - 8 * 86_400_000)).toBe('1w ago');
    expect(relativeTime(NOW, NOW - 61 * 86_400_000)).toBe('2mo ago');
    expect(relativeTime(NOW, NOW - 400 * 86_400_000)).toBe('1y ago');
    expect(relativeTime(NOW, NOW + 5000)).toBe('just now');
  });
});

describe('rowText', () => {
  it('shows the project only when it is another or the scope is All, the first message under a name, and msgs · time', () => {
    expect(rowText(entry(), { scope: 'project', cwd: '/home/me/shop', now: NOW })).toEqual({ title: 'Fix the login', titled: true, subtitle: '', meta: '12 msgs · 2h ago', elsewhere: false });
    expect(rowText(entry({ name: 'Login', messageCount: 1 }), { scope: 'all', cwd: '/home/me/shop', now: NOW })).toEqual({
      title: 'Login',
      titled: true,
      subtitle: 'shop · Fix the login',
      meta: '1 msg · 2h ago',
      elsewhere: false,
    });
    expect(rowText(entry({ project: 'blog', messageCount: null }), { scope: 'all', cwd: '/home/me/shop', now: NOW })).toMatchObject({ subtitle: 'blog', meta: '2h ago', elsewhere: true });
  });

  it('dims an empty session’s title', () => {
    expect(rowText(entry({ messageCount: 0, firstMessage: '(no messages)' }), { scope: 'project', cwd: '/home/me/shop', now: NOW }).titled).toBe(false);
  });
});

describe('switchScope', () => {
  it('switches by id in this project; in All only a session named after this project, scoped to it', () => {
    expect(switchScope('project', entry(), '/home/me/shop')).toEqual({});
    expect(switchScope('all', entry(), '/home/me/shop')).toEqual({ scope: 'project' });
    expect(switchScope('all', entry({ project: 'blog' }), '/home/me/shop')).toBeNull();
  });
});
