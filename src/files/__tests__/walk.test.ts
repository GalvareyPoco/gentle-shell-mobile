import type { FsListing } from '../../relay/tools';
import { rankFiles, walkFiles } from '../walk';

const dir = (name: string) => ({ name, isDir: true, hidden: false, ignored: false });
const file = (name: string) => ({ name, isDir: false, hidden: false, ignored: false });

const TREE: Record<string, FsListing> = {
  '/r': { entries: [dir('src'), dir('docs'), file('README.md'), file('package.json')], truncated: false } as FsListing,
  '/r/src': { entries: [dir('ui'), file('index.ts')], truncated: false } as FsListing,
  '/r/src/ui': { entries: [file('Button.tsx')], truncated: false } as FsListing,
  '/r/docs': { entries: [file('guide.md')], truncated: false } as FsListing,
};

describe('walkFiles', () => {
  it('lists every file under the root, relative, folder by folder (the server leaves ignored ones out)', async () => {
    const asked: string[] = [];
    const files = await walkFiles(async (path) => (asked.push(path), TREE[path]), '/r');
    expect(files).toEqual(['README.md', 'package.json', 'src/index.ts', 'docs/guide.md', 'src/ui/Button.tsx']);
    expect(asked).toEqual(['/r', '/r/src', '/r/docs', '/r/src/ui']);
  });

  it('stops at the cap, and skips a folder it can’t read', async () => {
    expect(await walkFiles(async (path) => TREE[path], '/r', { cap: 3 })).toEqual(['README.md', 'package.json', 'src/index.ts']);
    const files = await walkFiles(async (path) => {
      if (path === '/r/src') throw new Error('denied');
      return TREE[path];
    }, '/r');
    expect(files).toEqual(['README.md', 'package.json', 'docs/guide.md']);
  });
});

it('walkFiles asks for no more folders once nobody wants the list', async () => {
  const asked: string[] = [];
  await walkFiles(async (path) => (asked.push(path), TREE[path]), '/r', { wanted: () => asked.length < 2 });
  expect(asked).toEqual(['/r', '/r/src']);
});

describe('rankFiles (fuzzy.rs rank_files)', () => {
  const files = ['src/ui/Button.tsx', 'README.md', 'docs/guide.md', 'src/index.ts', 'docs/readme-old.md'];

  it('keeps the order up to the cap with no query', () => {
    expect(rankFiles(files, '', 2)).toEqual(['src/ui/Button.tsx', 'README.md']);
  });

  it('ranks a name match before a path match (+50), then by score and the shorter path', () => {
    expect(rankFiles(files, 'readme', 8)).toEqual(['README.md', 'docs/readme-old.md']);
    expect(rankFiles(files, 'ui', 8)).toEqual(['docs/guide.md', 'src/ui/Button.tsx']);
    expect(rankFiles(files, 'docs', 8)).toEqual(['docs/guide.md', 'docs/readme-old.md']);
    expect(rankFiles(files, 'zzz', 8)).toEqual([]);
  });
});
