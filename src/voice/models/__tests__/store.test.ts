import { MemoryStorage } from '../../../machines/store';
import type { SpeechModel } from '../catalog';
import type { DownloadOptions, ModelFiles } from '../files';
import { ModelStore, VOICE_MODELS_KEY } from '../store';

const model = (id: string, bytes: number): SpeechModel => ({
  id,
  name: id,
  engine: 'whisper',
  file: `${id}.bin`,
  url: `https://models.test/${id}.bin`,
  bytes,
  sha256: `sha-${id}`,
  languages: 'multilingual',
  license: 'MIT',
});
const CATALOG = [model('a', 1000), model('b', 2000)];

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((done) => setTimeout(done, 0));

class FakeFiles implements ModelFiles {
  readonly disk = new Map<string, number>();
  readonly downloads: { url: string; part: string; options: DownloadOptions; end: Deferred<void> }[] = [];
  readonly installs: string[] = [];
  free: number | null = 10_000_000_000;
  hash: () => Promise<string> = async () => 'sha-a';
  beforeInstall: () => Promise<void> = async () => undefined;
  afterInstall: () => Promise<void> = async () => undefined;

  freeBytes = () => this.free;
  partUri = (name: string) => `cache/${name}`;
  installedUri = (name: string) => `models/${name}`;
  size = (uri: string) => this.disk.get(uri) ?? null;
  remove = (uri: string) => void this.disk.delete(uri);
  clearParts = () => {
    for (const uri of this.parts()) this.disk.delete(uri);
  };
  download = (url: string, part: string, options: DownloadOptions) => {
    const end = deferred<void>();
    this.downloads.push({ url, part, options, end });
    this.disk.set(part, 1);
    options.signal.addEventListener('abort', () => end.reject(new Error('aborted')));
    return end.promise;
  };
  sha256 = () => this.hash();
  install = async (part: string, name: string) => {
    this.installs.push(name);
    await this.beforeInstall();
    this.disk.set(this.installedUri(name), this.disk.get(part) ?? 0);
    this.disk.delete(part);
    await this.afterInstall();
  };

  parts = () => [...this.disk.keys()].filter((uri) => uri.startsWith('cache/'));
  finish(size: number, at = this.downloads.length - 1) {
    const download = this.downloads[at]!;
    this.disk.set(download.part, size);
    download.end.resolve();
  }
}

function setup(installed: Record<string, number> = {}, storage = new MemoryStorage()) {
  const files = new FakeFiles();
  for (const [name, size] of Object.entries(installed)) files.disk.set(`models/${name}`, size);
  const clock = { now: 0 };
  const store = new ModelStore({ storage, files, catalog: CATALOG, now: () => clock.now });
  return { files, storage, store, clock, state: (id: string) => store.get().models[id] };
}

it('reads installed models from disk by exact size and drops leftover parts', async () => {
  const { files, store, state } = setup({ 'a.bin': 1000, 'b.bin': 1999 });
  files.disk.set('cache/a.bin.part', 5);
  await store.load();
  expect(store.get().loaded).toBe(true);
  expect(state('a')).toEqual({ state: 'installed' });
  expect(state('b')).toEqual({ state: 'absent' });
  expect(files.parts()).toEqual([]);
});

it('downloads, verifies and installs, with stable snapshots', async () => {
  const { files, store, state, clock } = setup();
  await store.load();
  const seen: unknown[] = [];
  const stop = store.subscribe(() => {
    if (seen.at(-1) !== state('a')) seen.push(state('a'));
  });
  const done = store.download('a');
  await flush();
  expect(files.downloads[0]!.url).toBe('https://models.test/a.bin');
  expect(files.downloads[0]!.part).toMatch(/\.part$/);
  const { onProgress } = files.downloads[0]!.options;
  clock.now = 199;
  onProgress(100);
  clock.now = 200;
  onProgress(200);
  clock.now = 300;
  onProgress(300);
  clock.now = 400;
  onProgress(400);
  expect(store.get()).toBe(store.get());
  files.finish(1000);
  expect(await done).toBe('installed');
  expect(seen).toEqual([
    { state: 'downloading', received: 0, total: 1000 },
    { state: 'downloading', received: 200, total: 1000 },
    { state: 'downloading', received: 400, total: 1000 },
    { state: 'verifying' },
    { state: 'installed' },
  ]);
  expect([...files.disk]).toEqual([['models/a.bin', 1000]]);
  stop();
  await store.remove('a');
  expect(seen).toHaveLength(5);
});

it('refuses a second download, an unknown model and an installed one', async () => {
  const { files, store, state } = setup({ 'b.bin': 2000 });
  const first = store.download('a');
  expect(await store.download('b')).toBe('refused');
  expect(await store.download('a')).toBe('refused');
  await flush();
  expect(files.downloads).toHaveLength(1);
  files.finish(1000);
  await first;
  expect(await store.download('nope')).toBe('refused');
  expect(await store.download('b')).toBe('refused');
  expect(state('b')).toEqual({ state: 'installed' });
  expect(files.downloads).toHaveLength(1);
});

it('checks free space before the network', async () => {
  const { files, store, state } = setup();
  files.free = 1000 + 200_000_000 - 1;
  expect(await store.download('a')).toBe('failed');
  expect(state('a')).toEqual({ state: 'failed', reason: 'space' });
  expect(files.downloads).toHaveLength(0);
});

it('tells a network failure from a full disk, and can retry', async () => {
  const { files, store, state } = setup();
  let done = store.download('a');
  await flush();
  files.downloads[0]!.end.reject(new Error('offline'));
  expect(await done).toBe('failed');
  expect(state('a')).toEqual({ state: 'failed', reason: 'network' });
  expect(files.parts()).toEqual([]);

  done = store.download('a');
  await flush();
  files.free = 10;
  files.downloads[1]!.end.reject(new Error('write failed'));
  expect(await done).toBe('failed');
  expect(state('a')).toEqual({ state: 'failed', reason: 'space' });
  expect(files.parts()).toEqual([]);
});

it.each([
  ['size', 999, 'sha-a'],
  ['SHA-256', 1000, 'sha-other'],
])('never installs a file with the wrong %s', async (_what, size, hash) => {
  const { files, store, state } = setup();
  files.hash = async () => hash;
  const done = store.download('a');
  await flush();
  files.finish(size);
  expect(await done).toBe('failed');
  expect(state('a')).toEqual({ state: 'failed', reason: 'checksum' });
  expect(files.installs).toEqual([]);
  expect([...files.disk]).toEqual([]);
});

it('reports a failed install as storage and leaves nothing behind', async () => {
  const { files, store, state } = setup();
  files.beforeInstall = async () => {
    throw new Error('read only');
  };
  const done = store.download('a');
  await flush();
  files.finish(1000);
  expect(await done).toBe('failed');
  expect(state('a')).toEqual({ state: 'failed', reason: 'storage' });
  expect([...files.disk]).toEqual([]);
});

it('cancels while downloading and ignores late progress', async () => {
  const { files, store, state, clock } = setup();
  const done = store.download('a');
  await flush();
  await store.cancel('b');
  expect(state('a')?.state).toBe('downloading');
  await store.cancel('a');
  clock.now = 10_000;
  files.downloads[0]!.options.onProgress(900);
  expect(await done).toBe('cancelled');
  expect(state('a')).toEqual({ state: 'absent' });
  expect([...files.disk]).toEqual([]);
});

it('cancels while verifying and ignores the late hash', async () => {
  const { files, store, state } = setup();
  const hash = deferred<string>();
  files.hash = () => hash.promise;
  const done = store.download('a');
  await flush();
  files.finish(1000);
  await flush();
  expect(state('a')).toEqual({ state: 'verifying' });
  await store.cancel('a');
  expect([...files.disk]).toEqual([]);
  hash.resolve('sha-a');
  expect(await done).toBe('cancelled');
  await flush();
  expect(state('a')).toEqual({ state: 'absent' });
  expect(files.installs).toEqual([]);
});

it('undoes an install that ends after the cancel, before a new download starts', async () => {
  const { files, store, state } = setup();
  const gate = deferred<void>();
  files.beforeInstall = () => gate.promise;
  const first = store.download('a');
  await flush();
  files.finish(1000);
  await flush();
  expect(files.installs).toEqual(['a.bin']);
  const cancelled = store.cancel('a');
  expect(state('a')).toEqual({ state: 'absent' });
  const second = store.download('a');
  await flush();
  expect(files.downloads).toHaveLength(1);
  gate.resolve();
  await cancelled;
  expect(await first).toBe('cancelled');
  await flush();
  expect(files.size('models/a.bin')).toBeNull();
  expect(files.downloads).toHaveLength(2);
  expect(files.downloads[1]!.part).not.toBe(files.downloads[0]!.part);
  files.finish(1000);
  expect(await second).toBe('installed');
  expect([...files.disk]).toEqual([['models/a.bin', 1000]]);
});

it('never shows a model as installed when the cancel lands after its file was written', async () => {
  const { files, store, state } = setup();
  const gate = deferred<void>();
  files.afterInstall = () => gate.promise;
  const done = store.download('a');
  await flush();
  files.finish(1000);
  await flush();
  expect(files.size('models/a.bin')).toBe(1000);
  const cancelled = store.cancel('a');
  expect(state('a')).toEqual({ state: 'absent' });
  gate.resolve();
  await cancelled;
  expect(await done).toBe('cancelled');
  expect(state('a')).toEqual({ state: 'absent' });
  expect([...files.disk]).toEqual([]);
});

it('fails, and frees the slot, when the models folder is unavailable', async () => {
  const { files, store, state } = setup();
  files.installedUri = () => {
    throw new Error('no native module');
  };
  const done = store.download('a');
  await flush();
  files.finish(1000);
  expect(await done).toBe('failed');
  expect(state('a')).toEqual({ state: 'failed', reason: 'storage' });
  expect(files.parts()).toEqual([]);
  void store.download('b');
  await flush();
  expect(files.downloads).toHaveLength(2);
});

it('selects only installed models and persists nothing but the id', async () => {
  const { files, storage, store } = setup({ 'a.bin': 1000 });
  expect(await store.select('b')).toBe(false);
  expect(await store.select('nope')).toBe(false);
  expect(store.get().selected).toBeNull();
  expect(await storage.getItem(VOICE_MODELS_KEY)).toBeNull();
  expect(await store.select('a')).toBe(true);
  expect(await store.resolveSelected()).toEqual({ model: CATALOG[0], path: 'models/a.bin' });
  expect(JSON.parse((await storage.getItem(VOICE_MODELS_KEY))!)).toEqual({ selected: 'a' });

  const next = setup({ 'a.bin': 1000 }, storage);
  await next.store.load();
  expect(next.store.get().selected).toBe('a');

  files.disk.delete('models/a.bin');
  expect(await store.resolveSelected()).toBe('missing');
  const gone = setup({}, storage);
  await gone.store.load();
  expect(gone.store.get().selected).toBeNull();
  expect(await gone.store.resolveSelected()).toBe('missing');
});

it('clears the selection when its model is removed', async () => {
  const { files, storage, store, state } = setup({ 'a.bin': 1000, 'b.bin': 2000 });
  await store.select('a');
  await store.remove('b');
  expect(store.get().selected).toBe('a');
  await store.remove('a');
  expect(state('a')).toEqual({ state: 'absent' });
  expect(store.get().selected).toBeNull();
  expect(await store.resolveSelected()).toBeNull();
  expect([...files.disk]).toEqual([]);
  expect(JSON.parse((await storage.getItem(VOICE_MODELS_KEY))!)).toEqual({ selected: null });
});

it('selects a downloaded model by itself when none is selected, and only then', async () => {
  const { files, storage, store } = setup();
  const stored = async () => JSON.parse((await storage.getItem(VOICE_MODELS_KEY)) ?? 'null');
  let done = store.download('a');
  await flush();
  files.finish(1000);
  expect(await done).toBe('installed');
  expect(store.get().selected).toBe('a');
  expect(await stored()).toEqual({ selected: 'a' });

  done = store.download('b');
  await flush();
  files.hash = async () => 'sha-b';
  files.finish(2000);
  expect(await done).toBe('installed');
  expect(store.get().selected).toBe('a');

  await store.remove('a');
  expect(store.get()).toMatchObject({ selected: null, missing: null, models: { b: { state: 'installed' } } });
  expect(await stored()).toEqual({ selected: null });
});

it('selects nothing after a download that fails or is cancelled', async () => {
  const { files, store } = setup();
  let done = store.download('a');
  await flush();
  files.finish(999);
  expect(await done).toBe('failed');
  done = store.download('a');
  await flush();
  await store.cancel('a');
  expect(await done).toBe('cancelled');
  expect(store.get().selected).toBeNull();
});

it('removing a model that is downloading cancels it', async () => {
  const { files, store, state } = setup();
  const done = store.download('a');
  await flush();
  await store.remove('a');
  expect(await done).toBe('cancelled');
  expect(state('a')).toEqual({ state: 'absent' });
  expect([...files.disk]).toEqual([]);
});

it('loads with unreadable storage', async () => {
  const storage = new MemoryStorage();
  await storage.setItem(VOICE_MODELS_KEY, '{nope');
  const { store, state } = setup({ 'a.bin': 1000 }, storage);
  await store.load();
  expect(store.get().selected).toBeNull();
  expect(state('a')).toEqual({ state: 'installed' });
});

describe('a selected model whose file is gone', () => {
  async function selectedThenGone() {
    const first = setup({ 'a.bin': 1000 });
    await first.store.select('a');
    const next = setup({}, first.storage);
    await next.store.load();
    return next;
  }

  it('is remembered as missing after a restart, until another model is downloaded', async () => {
    const { store, storage, files } = await selectedThenGone();
    expect(store.get()).toMatchObject({ selected: null, missing: 'a' });
    expect(await store.resolveSelected()).toBe('missing');
    const done = store.download('b');
    await flush();
    files.hash = async () => 'sha-b';
    files.finish(2000);
    expect(await done).toBe('installed');
    expect(store.get()).toMatchObject({ selected: 'b', missing: null });
    expect(JSON.parse((await storage.getItem(VOICE_MODELS_KEY))!)).toEqual({ selected: 'b' });
  });

  it('is selected again once it is downloaded again', async () => {
    const { store, files } = await selectedThenGone();
    const done = store.download('a');
    await flush();
    files.finish(1000);
    expect(await done).toBe('installed');
    expect(store.get()).toMatchObject({ selected: 'a', missing: null });
  });

  it('is noticed while the app runs, too', async () => {
    const { store, files, state } = setup({ 'a.bin': 1000 });
    await store.select('a');
    expect(await store.resolveSelected()).toEqual({ model: CATALOG[0], path: 'models/a.bin' });
    files.disk.delete('models/a.bin');
    expect(await store.resolveSelected()).toBe('missing');
    expect(store.get()).toMatchObject({ selected: null, missing: 'a' });
    expect(state('a')).toEqual({ state: 'absent' });
  });
});

it('keeps the previous selection when the new one cannot be saved', async () => {
  const { storage, store } = setup({ 'a.bin': 1000, 'b.bin': 2000 });
  await store.select('a');
  const write = jest.spyOn(storage, 'setItem').mockRejectedValueOnce(new Error('full'));
  await expect(store.select('b')).rejects.toThrow('full');
  write.mockRestore();
  expect(store.get().selected).toBe('a');
  expect(await store.select('b')).toBe(true);
  expect(store.get().selected).toBe('b');
});
