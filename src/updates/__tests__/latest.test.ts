import { ENGRAM_LATEST, fetchEngramLatest, fetchShellLatest, NPM_LATEST, type Fetcher } from '../latest';
import { MemoryStorage } from '../../machines/store';
import { readSkipped, skipVersion, SKIP_KEY } from '../skip';

function fetcher(answers: Record<string, { ok?: boolean; body: unknown } | Error>): Fetcher & { urls: string[] } {
  const urls: string[] = [];
  const f = (async (url: string) => {
    urls.push(url);
    const answer = answers[url];
    if (!answer) throw new Error(`no answer for ${url}`);
    if (answer instanceof Error) throw answer;
    return { ok: answer.ok ?? true, json: async () => answer.body };
  }) as Fetcher & { urls: string[] };
  f.urls = urls;
  return f;
}

describe('fetchShellLatest (registry.rs)', () => {
  it('reads a stable version from the npm registry', async () => {
    const f = fetcher({ [NPM_LATEST]: { body: { name: 'gentle-pi', version: '5.4.0' } } });
    await expect(fetchShellLatest(f)).resolves.toBe('5.4.0');
    expect(f.urls).toEqual(['https://registry.npmjs.org/gentle-pi/latest']);
  });

  it('is null for anything else', async () => {
    await expect(fetchShellLatest(fetcher({ [NPM_LATEST]: { body: { version: '5.4.0-beta.1' } } }))).resolves.toBeNull();
    await expect(fetchShellLatest(fetcher({ [NPM_LATEST]: { ok: false, body: { version: '5.4.0' } } }))).resolves.toBeNull();
    await expect(fetchShellLatest(fetcher({ [NPM_LATEST]: new Error('offline') }))).resolves.toBeNull();
    await expect(fetchShellLatest(fetcher({ [NPM_LATEST]: { body: null } }))).resolves.toBeNull();
  });
});

describe('fetchEngramLatest (setup/fetch.rs)', () => {
  it('reads the latest release’s tag', async () => {
    const f = fetcher({ [ENGRAM_LATEST]: { body: { tag_name: 'v3.8.0' } } });
    await expect(fetchEngramLatest(f)).resolves.toBe('3.8.0');
    expect(f.urls).toEqual(['https://api.github.com/repos/Gentleman-Programming/engram/releases/latest']);
  });

  it('is null for a tag that isn’t a stable version', async () => {
    await expect(fetchEngramLatest(fetcher({ [ENGRAM_LATEST]: { body: { tag_name: 'nightly' } } }))).resolves.toBeNull();
    await expect(fetchEngramLatest(fetcher({ [ENGRAM_LATEST]: new Error('rate limited') }))).resolves.toBeNull();
  });
});

describe('Skip this version, kept on the phone per machine', () => {
  it('remembers the version skipped on each machine apart', async () => {
    const storage = new MemoryStorage();
    await expect(readSkipped(storage, 'm1')).resolves.toBeNull();
    await skipVersion(storage, 'm1', '5.4.0');
    await skipVersion(storage, 'm2', '5.3.0');
    await expect(readSkipped(storage, 'm1')).resolves.toBe('5.4.0');
    await expect(readSkipped(storage, 'm2')).resolves.toBe('5.3.0');
    expect(JSON.parse((await storage.getItem(SKIP_KEY))!)).toEqual({ m1: '5.4.0', m2: '5.3.0' });
  });

  it('keeps only a stable version, and reads a broken store as nothing skipped', async () => {
    const storage = new MemoryStorage();
    await expect(skipVersion(storage, 'm1', '5.4.0; rm')).rejects.toThrow();
    await expect(storage.getItem(SKIP_KEY)).resolves.toBeNull();
    await storage.setItem(SKIP_KEY, '{nope');
    await expect(readSkipped(storage, 'm1')).resolves.toBeNull();
  });
});
