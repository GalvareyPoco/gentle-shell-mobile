import { expoModelFiles } from '../files';

type MockPart = string | { uri: string };

interface MockTask {
  url: string;
  uri: string;
  options: { sessionType: string; onProgress: (p: { bytesWritten: number; totalBytes: number }) => void };
  cancelled: boolean;
  resolve: (file: { uri: string } | null) => void;
  reject: (error: Error) => void;
}

const mockDisk = new Map<string, number>();
const mockTasks: MockTask[] = [];

jest.mock('expo-file-system', () => {
  const join = (parts: MockPart[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: MockPart[]) {
      this.uri = join(parts);
      if (!this.uri.startsWith('file://')) throw new Error('not a file URI');
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    get size() {
      return mockDisk.get(this.uri) ?? 0;
    }
    delete() {
      if (!mockDisk.delete(this.uri)) throw new Error('missing');
    }
    async digest(algorithm: string) {
      return `${algorithm}:${this.uri}`;
    }
    static createDownloadTask(url: string, to: { uri: string }, options: MockTask['options']) {
      const task = { url, uri: to.uri, options, cancelled: false } as MockTask;
      mockTasks.push(task);
      return {
        downloadAsync: () =>
          new Promise((resolve, reject) => {
            task.resolve = resolve;
            task.reject = reject;
          }),
        cancel: () => {
          task.cancelled = true;
        },
      };
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: MockPart[]) {
      this.uri = join(parts);
    }
    get exists() {
      return [...mockDisk.keys()].some((k) => k.startsWith(`${this.uri}/`));
    }
    delete() {
      for (const k of [...mockDisk.keys()]) if (k.startsWith(`${this.uri}/`)) mockDisk.delete(k);
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' }, availableDiskSpace: 42 } };
});

const installModel = jest.fn(async (_from: string, name: string) => `file:///models/${name}`);
const files = expoModelFiles({ modelsDirectory: () => '/models', installModel });
const flush = () => new Promise<void>((done) => setTimeout(done, 0));

beforeEach(() => {
  mockDisk.clear();
  mockTasks.length = 0;
});

it('reads, hashes and deletes files, and installs through the installer', async () => {
  const uri = files.installedUri('a.bin');
  expect(uri).toBe('file:///models/a.bin');
  expect(files.freeBytes()).toBe(42);
  expect(files.size(uri)).toBeNull();
  files.remove(uri);
  mockDisk.set(uri, 7);
  expect(files.size(uri)).toBe(7);
  expect(await files.sha256(uri)).toBe('SHA-256:file:///models/a.bin');
  files.remove(uri);
  expect(files.size(uri)).toBeNull();
  await files.install('file:///cache/x.part', 'a.bin');
  expect(installModel).toHaveBeenCalledWith('file:///cache/x.part', 'a.bin');
});

it('clears only its own parts', () => {
  mockDisk.set(files.partUri('a.part'), 1);
  mockDisk.set('file:///cache/other', 1);
  files.clearParts();
  files.clearParts();
  expect([...mockDisk.keys()]).toEqual(['file:///cache/other']);
});

it('downloads in the foreground and reports the bytes received', async () => {
  const onProgress = jest.fn();
  const part = files.partUri('a.part');
  const done = files.download('https://models.test/a', part, { signal: new AbortController().signal, onProgress });
  expect(mockTasks[0]).toMatchObject({ url: 'https://models.test/a', uri: part, options: { sessionType: 'foreground' } });
  mockTasks[0]!.options.onProgress({ bytesWritten: 5, totalBytes: -1 });
  expect(onProgress).toHaveBeenCalledWith(5);
  mockTasks[0]!.resolve({ uri: part });
  await expect(done).resolves.toBeUndefined();

  const failing = files.download('https://models.test/a', part, { signal: new AbortController().signal, onProgress });
  mockTasks[1]!.reject(new Error('HTTP 500'));
  await expect(failing).rejects.toThrow('HTTP 500');
});

it('ends on abort without waiting for the native task, and deletes a late file', async () => {
  const controller = new AbortController();
  const part = files.partUri('a.part');
  const done = files.download('https://models.test/a', part, { signal: controller.signal, onProgress: () => undefined });
  controller.abort();
  await expect(done).rejects.toThrow();
  expect(mockTasks[0]!.cancelled).toBe(true);
  mockDisk.set(part, 9);
  mockTasks[0]!.resolve({ uri: part });
  await flush();
  expect(files.size(part)).toBeNull();
});

describe('unpacking', () => {
  const FILE = { file: 'a.tzf', bytes: 9, sha256: 'abc' };
  const written = { bytes: 9, sha256: 'abc' };
  const unpacker = (unpack: jest.Mock) => expoModelFiles({ modelsDirectory: () => 'file:///Application%20Support/voice-models', installModel }, { unpack });

  it('gives the native module plain paths and what the unpacked file has to be', async () => {
    const unpack = jest.fn(async () => ({ outcome: 'installed', written }));
    expect(await unpacker(unpack).unpack('file:///my%20cache/a.part', FILE)).toBe(true);
    expect(unpack).toHaveBeenCalledWith('/my cache/a.part', '/Application Support/voice-models/a.tzf', { bytes: 9, sha256: 'abc' });
  });

  it('tells a file that does not match, or is no gzip, from one that cannot be written', async () => {
    const other = unpacker(jest.fn(async () => ({ outcome: 'mismatch-and-removed', written })));
    expect(await other.unpack('file:///a.part', FILE)).toBe(false);
    const damaged = unpacker(jest.fn(async () => Promise.reject(Object.assign(new Error('damaged'), { code: 'ERR_GZIP' }))));
    expect(await damaged.unpack('file:///a.part', FILE)).toBe(false);
    const full = unpacker(jest.fn(async () => Promise.reject(Object.assign(new Error('full'), { code: 'ERR_STORAGE' }))));
    await expect(full.unpack('file:///a.part', FILE)).rejects.toThrow('full');
    await expect(files.unpack('file:///a.part', FILE)).rejects.toThrow();
  });
});
