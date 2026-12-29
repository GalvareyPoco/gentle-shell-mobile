import { MemoryStorage } from '../../../machines/store';
import { SPEECH_MODELS } from '../../../voice/models/catalog';
import type { DownloadOptions, ModelFiles } from '../../../voice/models/files';
import { ModelStore } from '../../../voice/models/store';
import { createLocalVoice, type LocalVoice } from '../../../voice/local/app';
import { deferred, FakeRecorder, FakeSpeech, type Deferred } from './fakes';

export class FakeModelFiles implements ModelFiles {
  readonly disk = new Map<string, number>();
  readonly downloads: { url: string; part: string; options: DownloadOptions; end: Deferred<void> }[] = [];
  free: number | null = 50_000_000_000;
  removeError: Error | null = null;

  freeBytes = () => this.free;
  partUri = (name: string) => `cache/${name}`;
  installedUri = (name: string) => `models/${name}`;
  size = (uri: string) => this.disk.get(uri) ?? null;
  remove = (uri: string) => {
    if (this.removeError && uri.startsWith('models/')) throw this.removeError;
    this.disk.delete(uri);
  };
  clearParts = () => undefined;
  download = (url: string, part: string, options: DownloadOptions) => {
    const end = deferred<void>();
    this.downloads.push({ url, part, options, end });
    options.signal.addEventListener('abort', () => end.reject(new Error('aborted')));
    return end.promise;
  };
  sha256 = async (uri: string) => SPEECH_MODELS.find((model) => uri.includes(model.file))!.sha256;
  install = async (part: string, name: string) => {
    this.disk.set(this.installedUri(name), this.disk.get(part) ?? 0);
    this.disk.delete(part);
  };
  finish() {
    const { url, part, end } = this.downloads[this.downloads.length - 1]!;
    this.disk.set(part, SPEECH_MODELS.find((model) => model.url === url)!.bytes);
    end.resolve();
  }
}

export interface FakeVoice {
  voice: LocalVoice;
  files: FakeModelFiles;
  recorder: FakeRecorder;
  speech: FakeSpeech;
  storage: MemoryStorage;
}

export function fakeVoice(options: { installed?: readonly string[]; storage?: MemoryStorage; hardware?: Partial<ReturnType<LocalVoice['hardware']>> } = {}): FakeVoice {
  const files = new FakeModelFiles();
  for (const model of SPEECH_MODELS) if (options.installed?.includes(model.id)) files.disk.set(`models/${model.file}`, model.bytes);
  const storage = options.storage ?? new MemoryStorage();
  const recorder = new FakeRecorder();
  const speech = new FakeSpeech();
  const voice = createLocalVoice({
    store: new ModelStore({ storage, files }),
    recorder,
    load: speech.load,
    hardware: () => ({ totalMemory: 8 * 1024 ** 3, cores: 8, arch: 'arm64', lowRam: false, ...options.hardware }),
    freeBytes: files.freeBytes,
  });
  return { voice, files, recorder, speech, storage };
}
