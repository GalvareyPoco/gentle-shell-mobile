import { runPage, type PageRow } from '../../testing/terminal/testPage';

type Found = { type: string; url?: string; path?: string; line?: number; column?: number };

const COLS = 200;
const found = (text: string): Found[] => runPage({ rows: [{ text }], cols: COLS }).tapped(0);
const path = (name: string, line?: number, column?: number): Found => ({ type: 'path', path: name, ...(line ? { line } : {}), ...(column ? { column } : {}) });
const web = (url: string): Found => ({ type: 'link', url });

const spans = (rows: PageRow[], row: number, cols: number) => runPage({ rows, cols }).linksAt(row).map((l) => [l.range.start.x, l.range.start.y, l.range.end.x, l.range.end.y]);

describe('paths in the terminal', () => {
  it.each<[string, Found[]]>([
    ['/etc/hosts', [path('/etc/hosts')]],
    ['cat ~/notes.md', [path('~/notes.md')]],
    ['cd ~/', [path('~/')]],
    ['./run.sh and ../lib/a.ts', [path('./run.sh'), path('../lib/a.ts')]],
    ['cd ../..', [path('../..')]],
    ['at src/app.ts now', [path('src/app.ts')]],
    ['src/components', [path('src/components')]],
    ['src/ notes/', [path('src/'), path('notes/')]],
    ['package.json  README.md  archive.tar.gz', [path('package.json'), path('README.md'), path('archive.tar.gz')]],
    ['.gitignore .env .env.local', [path('.gitignore'), path('.env'), path('.env.local')]],
    ['make: *** [Makefile:12: all] Error 1', [path('Makefile', 12)]],
    [' M src/app.ts', [path('src/app.ts')]],
    ['icon@2x.png', [path('icon@2x.png')]],
    ['app/[slug]/page.tsx', [path('app/[slug]/page.tsx')]],
    ['app/(shop)/page.tsx:3', [path('app/(shop)/page.tsx', 3)]],
    ['node_modules/@types/node/index.d.ts', [path('node_modules/@types/node/index.d.ts')]],
    ['docs/guía.md docs/案内.md', [path('docs/guía.md'), path('docs/案内.md')]],
    ['--config=src/a.json', [path('src/a.json')]],
    ['x·f.rs|g.rs > h.rs', [path('f.rs'), path('g.rs'), path('h.rs')]],
    ['PATH=/usr/bin:/bin', [path('/usr/bin'), path('/bin')]],
    ['{"file":"src/a.ts","n":1}', [path('src/a.ts')]],
    ['error: src/err.rs', [path('src/err.rs')]],
    ['@src/app.ts look', [path('src/app.ts')]],
    ['v2/schema.sql 1/2.ts', [path('v2/schema.sql'), path('1/2.ts')]],
  ])('finds %j', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });

  it.each<[string, Found[]]>([
    ['src/app.ts:42', [path('src/app.ts', 42)]],
    ['src/app.ts:42:7', [path('src/app.ts', 42, 7)]],
    ['src/app.ts:42:7: error TS2322', [path('src/app.ts', 42, 7)]],
    ['src/app.ts:42:const x = 1', [path('src/app.ts', 42)]],
    ['src/app.ts:42:7abc', [path('src/app.ts', 42)]],
    ['src/app.ts:10-20', [path('src/app.ts', 10)]],
    ['app.ts(42,7): error', [path('app.ts', 42, 7)]],
    ['src/a.rs(12, 5)', [path('src/a.rs', 12, 5)]],
    ['src/a.rs(12)', [path('src/a.rs', 12)]],
    ['src/a.rs[12, 5]: x', [path('src/a.rs', 12, 5)]],
    ['"app.ts", line 42', [path('app.ts', 42)]],
    ['  File "/srv/my app/main.py", line 42, in run', [path('/srv/my app/main.py', 42)]],
    ['src/a.js: line 3, col 5', [path('src/a.js', 3, 5)]],
    ['error in src/a.php on line 3', [path('src/a.php', 3)]],
    ['at run (/srv/app/a.js:10:5)', [path('/srv/app/a.js', 10, 5)]],
    ['at run(src/a.js:10:5)', [path('src/a.js', 10, 5)]],
    ['src/app.ts:0', [path('src/app.ts')]],
    ['src/app.ts:99999999999', [path('src/app.ts')]],
    ['src/a.ts:1,src/b.ts:2', [path('src/a.ts', 1), path('src/b.ts', 2)]],
  ])('reads the line and column of %j', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });

  it.each<[string, Found[]]>([
    ['see src/app.ts.', [path('src/app.ts')]],
    ['see (src/app.ts), and', [path('src/app.ts')]],
    ['[src/app.ts]; {src/b.ts}!', [path('src/app.ts'), path('src/b.ts')]],
    ['**src/app.ts** `src/b.ts`?', [path('src/app.ts'), path('src/b.ts')]],
    ['[the file](src/app.ts)', [path('src/app.ts')]],
    ['reading src/app.ts...', [path('src/app.ts')]],
    ['src/app.ts:42.', [path('src/app.ts', 42)]],
  ])('leaves the punctuation around %j out', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });

  it.each<[string, Found[]]>([
    ["'my file.ts'", [path('my file.ts')]],
    ['cat "src/my file.ts"', [path('src/my file.ts')]],
    ['cd "/home/me/My Projects"', [path('/home/me/My Projects')]],
    ['`src/b file.ts:4:2`', [path('src/b file.ts', 4, 2)]],
    ['"src/b file.ts":4', [path('src/b file.ts', 4)]],
    ['"/usr/bin/node /srv/app.ts"', [path('/usr/bin/node'), path('/srv/app.ts')]],
    ["it's src/app.ts, isn't it", [path('src/app.ts')]],
    ['"some words here" src/app.ts', [path('src/app.ts')]],
  ])('reads the quotes of %j', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });

  it.each<[string, Found[]]>([
    ['diff --git a/src/app.ts b/src/app.ts', [path('src/app.ts'), path('src/app.ts')]],
    ['diff --git a/old.ts b/new/name.ts', [path('old.ts'), path('new/name.ts')]],
    ['diff --git a/my file.ts b/my file.ts', [path('my file.ts'), path('my file.ts')]],
    ['--- a/src/app.ts', [path('src/app.ts')]],
    ['+++ b/LICENSE', [path('LICENSE')]],
    ['+++ b/my file.ts   ', [path('my file.ts')]],
    ['--- a/src/app.ts  2026-01-02 10:11:12.000 +0100', [path('src/app.ts')]],
    ['--- "a/my file.ts"', [path('my file.ts')]],
    ['--- /dev/null', []],
    ['--- app/a.ts', [path('app/a.ts')]],
    ['rename from a/x.ts', [path('a/x.ts')]],
  ])('reads the git header %j', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });

  it.each([
    '1.2.3 v1.2.3 1.2.3-beta.1 v20.11.1',
    '12:30:45 2026-12-26T12:30:45 26/12/2026 2026/12/26',
    '3/4 24/7 1.5/2.0 50%/75% 5MB/10MB 10/s',
    '--foo=bar --foo -x --no-color -I/usr/include',
    'me@example.com user@host.sh me@host:/srv/a.ts git@github.com:org/repo.git',
    'plain words, and more. Yes! e.g. i.e. etc...',
    'and/or yes/no n/a I/O TCP/IP',
    'text/html application/json image/png',
    'example.com github.com/org/repo localhost:3000 10.0.0.1:80',
    'console.log fs.log(x) res.json() Node.js',
    'ftp://host/a.ts file:///etc/hosts psql:/a.sql:12 webpack://app/a.ts',
    'C:\\Users\\me\\a.ts C:/Users/me/a.ts \\\\host\\share\\a.ts //host/share/a.ts',
    'src/**/*.ts $HOME/a.ts ${dir}/a.ts src/{a,b}.ts ./... src/lo…',
    '</div> <br/> // comment / ~ . ..',
    'node:internal/modules/cjs/loader:1200:14',
    'src/a\u202Egnp.ts src/a\u200Bb.ts',
  ])('finds nothing in %j', (text) => {
    expect(found(text)).toEqual([]);
  });

  it('leaves out a name too long to be a path', () => {
    expect(runPage({ rows: [{ text: `src/${'a'.repeat(1100)}` }], cols: 1200 }).tapped(0)).toEqual([]);
  });
});

describe('web addresses in the terminal', () => {
  it.each<[string, Found[]]>([
    ['Local: http://localhost:5173/', [web('http://localhost:5173/')]],
    ['see (https://x.dev/y.rs)., now', [web('https://x.dev/y.rs')]],
    ['[a](https://x.dev/y)', [web('https://x.dev/y')]],
    ['https://en.wikipedia.org/wiki/A_(b).', [web('https://en.wikipedia.org/wiki/A_(b)')]],
    ['"https://x.dev/a?b=c,d;e#f"', [web('https://x.dev/a?b=c,d;e#f')]],
    ["curl 'https://x.dev/a' -o a.ts", [web('https://x.dev/a'), path('a.ts')]],
    ['HTTPS://X.dev/a', [web('HTTPS://X.dev/a')]],
    ['at https://x.dev/a?token=YWI==, now', [web('https://x.dev/a?token=YWI==')]],
    ['https://user:pass@x.dev/', [web('https://user:pass@x.dev/')]],
    ['https://\u0430pple.com/', [web('https://\u0430pple.com/')]],
    ['xhttps://x.dev/y https:// http:///x', []],
  ])('reads %j', (text, expected) => {
    expect(found(text)).toEqual(expected);
  });
});

describe('the cells of a link', () => {
  it('covers the path and its line, in cells from 1', () => {
    expect(spans([{ text: 'at src/app.ts:42 now' }], 0, 40)).toEqual([[4, 1, 16, 1]]);
  });

  it('counts a wide character as two cells, and a combining mark as none', () => {
    expect(spans([{ text: '日本 src/案.ts x' }], 0, 40)).toEqual([[6, 1, 14, 1]]);
    expect(spans([{ text: '😀 a/e\u0301.ts x' }], 0, 40)).toEqual([[4, 1, 9, 1]]);
  });

  const wrapped: PageRow[] = [{ text: 'at src/lon' }, { text: 'g/name.ts:', wrapped: true }, { text: '42 x', wrapped: true }, { text: 'src/b.ts' }];
  it('takes a path wrapped over rows as one, asked from any of its rows', () => {
    for (const row of [0, 1, 2]) {
      expect(runPage({ rows: wrapped, cols: 10 }).tapped(row)).toEqual([path('src/long/name.ts', 42)]);
      expect(spans(wrapped, row, 10)).toEqual([[4, 1, 2, 3]]);
    }
    expect(runPage({ rows: wrapped, cols: 10 }).tapped(3)).toEqual([path('src/b.ts')]);
  });

  it('does not join rows the terminal did not wrap', () => {
    expect(runPage({ rows: [{ text: 'src/lon' }, { text: 'g/name.ts' }], cols: 9 }).tapped(0)).toEqual([path('src/lon')]);
  });

  it('skips the empty cell left when a wide character did not fit at the end of a row', () => {
    const rows = [{ text: 'src/a' }, { text: '案.ts', wrapped: true }];
    expect(runPage({ rows, cols: 6 }).tapped(0)).toEqual([path('src/a案.ts')]);
  });
});

describe('the bounds of the search', () => {
  it('looks for nothing on a row out of view, and reads only the asked row and what it wraps with', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ text: `src/f${i}.ts` }));
    const page = runPage({ rows, cols: 40, height: 10, viewportY: 20 });
    expect(page.linksAt(19)).toEqual([]);
    expect(page.linksAt(30)).toEqual([]);
    expect(page.read).toEqual([]);
    expect(page.tapped(25)).toEqual([path('src/f25.ts')]);
    expect([...new Set(page.read)].sort()).toEqual([25, 26]);
  });

  it('completes a path whose first row scrolled out of view', () => {
    const rows = [{ text: 'src/lo' }, { text: 'ng.ts', wrapped: true }];
    expect(runPage({ rows, cols: 6, viewportY: 1 }).tapped(1)).toEqual([path('src/long.ts')]);
  });

  it('reads a bounded part of a line wrapped over thousands of rows, and offers nothing it cut', () => {
    const rows = Array.from({ length: 3000 }, (_, i) => ({ text: 'a/'.repeat(40), wrapped: i > 0 }));
    const page = runPage({ rows, viewportY: 1490 });
    expect(page.linksAt(1500)).toEqual([]);
    expect(new Set(page.read).size).toBeLessThan(70);
  });

  it.each(['a/', 'a.', '"', "'a ", '(', ')', ':1', 'http://a', 'https://', '--- a/', 'a,', '\\', '1.', '@a/', '[a](', '" ', 'x=y.ts:'])('answers fast on a long row of %j', (unit) => {
    const page = runPage({ rows: Array.from({ length: 80 }, (_, i) => ({ text: unit.repeat(100).slice(0, 80), wrapped: i > 0 })), height: 80 });
    const start = performance.now();
    page.linksAt(40);
    expect(performance.now() - start).toBeLessThan(250);
  });
});

describe('a tap in the page', () => {
  it('does nothing when it ended a selection', () => {
    const page = runPage({ rows: [{ text: 'src/app.ts https://x.dev/' }] });
    page.state.selection = true;
    expect(page.tapped(0)).toEqual([]);
    page.state.selection = false;
    expect(page.tapped(0)).toHaveLength(2);
  });

  it('has xterm read the touched row again, since it keeps the links it found there before', () => {
    const page = runPage({ rows: [{ text: 'x' }], height: 10 });
    page.heard.pointerdown({ clientX: 30, clientY: 20 + 16 * 3 + 2 });
    expect(page.moves).toEqual([
      { x: 30, y: 20 + 8, bubbles: false },
      { x: 30, y: 20 + 16 * 3 + 2, bubbles: false },
    ]);
    page.moves.length = 0;
    page.heard.pointerdown({ clientX: 30, clientY: 22 });
    expect(page.moves[0].y).toBeGreaterThan(20 + 16);
    expect(page.posted.map((m) => m.type)).toEqual(['ready']);
  });
});
