import { NO_CAPABILITIES } from '../../relay/capabilities';
import { RelayRequestError } from '../../relay/errors';
import { hasHiddenCharacters, SHOWN_PATH_LIMIT, shownPath } from '../shownPath';
import { normalizePath, resolvePath, type PathRelay } from '../resolvePath';

const HOST = (message: string) => new RelayRequestError(message, 'host');

function machine({ cwd = '/home/me/shop/src', root = '/home/me/shop' as string | null, exec = true, files = [] as string[], dirs = [] as string[], odd = [] as string[], cut = '' } = {}) {
  const asked: string[] = [];
  const relay = {
    capabilities: { ...NO_CAPABILITIES, files: true, exec },
    tool: async (type: string) => {
      asked.push(type);
      return { type: 'terminals', terminals: [{ terminal: 't-1', cwd }] };
    },
    browse: async (path: string) => {
      asked.push(`browse ${path}`);
      return { path: '/home/me', parent: '/home', entries: [] };
    },
    exec: async (request: { cwd: string; argv: string[] }) => {
      asked.push(`exec ${request.argv.at(-1)}`);
      return root === null ? { code: 128, stdout: '', stderr: 'fatal: not a git repository', truncated: false } : { code: 0, stdout: `${root}\n`, stderr: '', truncated: false };
    },
    fsRead: async (path: string, limit: number) => {
      asked.push(`read ${path} ${limit}`);
      if (!files.includes(path)) throw HOST('not a regular file, or missing');
      return { len: 5, modified: null, data: new Uint8Array(0), truncated: true };
    },
    fsList: async (path: string, showIgnored?: boolean) => {
      asked.push(`list ${path} ${showIgnored}`);
      const inside = [...files, ...dirs, ...odd].filter((p) => p.startsWith(`${path === '/' ? '' : path}/`) && !p.slice(path.length + 1).includes('/'));
      if (!inside.length && !dirs.includes(path)) throw HOST('No such file or directory');
      const entries = inside.map((p) => ({ name: p.slice(p.lastIndexOf('/') + 1), isDir: dirs.includes(p), hidden: false, ignored: false }));
      return { entries: path === cut ? [] : entries, truncated: path === cut };
    },
  } as unknown as PathRelay;
  return { relay, asked };
}

const resolve = (relay: PathRelay, path: string) => resolvePath(relay, 't-1', path);

describe('resolvePath', () => {
  it('starts from the folder the shell is in now, reading only the size of the file', async () => {
    const { relay, asked } = machine({ files: ['/home/me/shop/src/app.ts'] });
    expect(await resolve(relay, './app.ts')).toEqual({ kind: 'file', path: '/home/me/shop/src/app.ts' });
    expect(asked).toEqual(['terminal_list', 'read /home/me/shop/src/app.ts 0']);
  });

  it('then looks from the repository’s root', async () => {
    const { relay } = machine({ files: ['/home/me/shop/src/app.ts'] });
    expect(await resolve(relay, 'src/app.ts')).toEqual({ kind: 'file', path: '/home/me/shop/src/app.ts' });
  });

  it('says where it looked when neither has it', async () => {
    const { relay } = machine();
    expect(await resolve(relay, 'src/no.ts')).toEqual({ kind: 'missing', looked: ['/home/me/shop/src/src/no.ts', '/home/me/shop/src/no.ts'] });
  });

  it('looks in one place once when the shell is at the root', async () => {
    const { relay } = machine({ cwd: '/home/me/shop' });
    expect(await resolve(relay, 'no.ts')).toEqual({ kind: 'missing', looked: ['/home/me/shop/no.ts'] });
  });

  it('tries only the shell’s folder outside a repository, or when the machine runs no programs', async () => {
    const outside = machine({ root: null });
    expect(await resolve(outside.relay, 'no.ts')).toEqual({ kind: 'missing', looked: ['/home/me/shop/src/no.ts'] });
    const none = machine({ exec: false, files: ['/home/me/shop/no.ts'] });
    expect(await resolve(none.relay, 'no.ts')).toEqual({ kind: 'missing', looked: ['/home/me/shop/src/no.ts'] });
    expect(none.asked.filter((a) => a.startsWith('exec'))).toEqual([]);
  });

  it.each([
    ['failed to load app.ts', '/home/me/shop/src/app.ts'],
    ['node src/app.ts', '/home/me/shop/src/app.ts'],
  ])('opens the file a quoted sentence ends in, when nothing has the name of all of it: %j', async (text, path) => {
    const { relay } = machine({ files: ['/home/me/shop/src/app.ts'] });
    expect(await resolve(relay, text)).toEqual({ kind: 'file', path });
  });

  it('prefers the name with spaces when it is there', async () => {
    const { relay } = machine({ files: ['/home/me/shop/src/my app.ts', '/home/me/shop/src/app.ts'] });
    expect(await resolve(relay, 'my app.ts')).toEqual({ kind: 'file', path: '/home/me/shop/src/my app.ts' });
  });

  it('says every place it looked when a sentence leads nowhere, and never takes a part of a path that says where it starts', async () => {
    const { relay } = machine({ root: null, files: ['/home/me/shop/src/b.ts'] });
    expect(await resolve(relay, 'cannot open no.ts')).toEqual({ kind: 'missing', looked: ['/home/me/shop/src/cannot open no.ts', '/home/me/shop/src/no.ts'] });
    expect(await resolve(relay, './my a/x b.ts')).toEqual({ kind: 'missing', looked: ['/home/me/shop/src/my a/x b.ts'] });
    expect(await resolve(relay, '/srv/my b.ts')).toEqual({ kind: 'missing', looked: ['/srv/my b.ts'] });
  });

  it('takes an absolute path as it is, and ~ from the account’s home', async () => {
    const { relay, asked } = machine({ files: ['/etc/hosts', '/home/me/notes.md'], dirs: ['/home/me'] });
    expect(await resolve(relay, '/etc/./x/../hosts')).toEqual({ kind: 'file', path: '/etc/hosts' });
    expect(asked).toEqual(['read /etc/hosts 0']);
    expect(await resolve(relay, '~/notes.md')).toEqual({ kind: 'file', path: '/home/me/notes.md' });
    expect(await resolve(relay, '~/')).toEqual({ kind: 'folder', path: '/home/me' });
    expect(asked).not.toContain('terminal_list');
  });

  it('knows a folder, also an ignored one and the root', async () => {
    const { relay, asked } = machine({ dirs: ['/srv/dist'] });
    expect(await resolve(relay, '/srv/dist/')).toEqual({ kind: 'folder', path: '/srv/dist' });
    expect(asked).toContain('list /srv true');
    expect(await resolve(relay, '/..')).toEqual({ kind: 'folder', path: '/' });
  });

  it('knows a folder its parent’s listing leaves out', async () => {
    const hidden = machine({ dirs: ['/srv/z'], files: ['/srv/z/a'], cut: '/srv' });
    expect(await resolve(hidden.relay, '/srv/z')).toEqual({ kind: 'folder', path: '/srv/z' });
  });

  it('does not take what is there but is no regular file or folder', async () => {
    const { relay } = machine({ odd: ['/dev/tty'] });
    expect(await resolve(relay, '/dev/tty')).toEqual({ kind: 'other', path: '/dev/tty' });
  });

  it('fails, never "not found", when the shell is not listed or the machine did not answer', async () => {
    const { relay } = machine();
    await expect(resolvePath(relay, 't-9', 'a.ts')).rejects.toThrow('The folder of this shell isn’t known.');
    const gone = { ...machine().relay, fsRead: async () => Promise.reject(new RelayRequestError('closed', 'closed')) } as unknown as PathRelay;
    await expect(resolve(gone, 'a.ts')).rejects.toThrow('closed');
    const cut = { ...machine().relay, exec: async () => Promise.reject(new RelayRequestError('late', 'timeout')) } as unknown as PathRelay;
    await expect(resolve(cut, 'a.ts')).rejects.toThrow('late');
  });
});

describe('normalizePath', () => {
  it.each([
    ['/a/b/../c/./d//e/', '/a/c/d/e'],
    ['/../..', '/'],
    ['/', '/'],
  ])('%j is %j', (path, expected) => expect(normalizePath(path)).toBe(expected));
});

describe('shownPath', () => {
  it('leaves out control and bidirectional characters', () => {
    expect(shownPath('/a/\u202Egnp\u0007.ts\u200B\u2066\u0085')).toBe('/a/gnp.ts');
    expect(hasHiddenCharacters('/a/\u202Eb')).toBe(true);
    expect(hasHiddenCharacters('/a/ñ 案 😀')).toBe(false);
  });

  it('keeps the start and the end of a very long one', () => {
    const shown = shownPath(`/start/${'x'.repeat(SHOWN_PATH_LIMIT)}/end.ts`);
    expect(shown.length).toBe(SHOWN_PATH_LIMIT);
    expect(shown.startsWith('/start/')).toBe(true);
    expect(shown).toContain('…');
    expect(shown.endsWith('/end.ts')).toBe(true);
  });
});
