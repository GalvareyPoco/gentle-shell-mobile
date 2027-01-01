import type { KeyValueStorage } from '../../machines/store';
import { installedFile, SPEECH_MODELS, type SpeechModel } from './catalog';
import type { ModelFiles } from './files';
import { requiredBytes } from './recommend';

export const VOICE_MODELS_KEY = 'gentle-shell-mobile/voice-models/v1';

export type FailureReason = 'network' | 'space' | 'checksum' | 'storage';

export type ModelStatus =
  | { state: 'absent' }
  | { state: 'downloading'; received: number; total: number }
  | { state: 'verifying' }
  | { state: 'unpacking' }
  | { state: 'installed' }
  | { state: 'failed'; reason: FailureReason };

export interface ModelsSnapshot {
  loaded: boolean;
  selected: string | null;
  missing: string | null;
  models: Readonly<Record<string, ModelStatus>>;
}

export interface SelectedModel {
  model: SpeechModel;
  path: string;
}

export type DownloadOutcome = 'installed' | 'failed' | 'cancelled' | 'refused';

export interface ModelStoreOptions {
  storage: KeyValueStorage;
  files: ModelFiles;
  catalog?: readonly SpeechModel[];
  now?: () => number;
}

const PROGRESS_INTERVAL_MS = 200;

const ABSENT: ModelStatus = { state: 'absent' };

export function isUnderWay(status: ModelStatus | undefined): boolean {
  return status?.state === 'downloading' || status?.state === 'verifying' || status?.state === 'unpacking';
}

interface Job {
  model: SpeechModel;
  controller: AbortController;
  done: Promise<DownloadOutcome>;
}

function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('cancelled'));
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function readSelected(raw: string | null): string | null {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== 'object' || !('selected' in value)) return null;
    return typeof value.selected === 'string' ? value.selected : null;
  } catch {
    return null;
  }
}

export class ModelStore {
  private readonly storage: KeyValueStorage;
  private readonly files: ModelFiles;
  readonly catalog: readonly SpeechModel[];
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();
  private snapshot: ModelsSnapshot;
  private loading: Promise<void> | null = null;
  private active: Job | null = null;
  private lastRun: Promise<unknown> = Promise.resolve();
  private saving: Promise<void> = Promise.resolve();
  private attempts = 0;

  constructor({ storage, files, catalog = SPEECH_MODELS, now = Date.now }: ModelStoreOptions) {
    this.storage = storage;
    this.files = files;
    this.catalog = catalog;
    this.now = now;
    this.snapshot = {
      loaded: false,
      selected: null,
      missing: null,
      models: Object.fromEntries(catalog.map((model) => [model.id, ABSENT])),
    };
  }

  readonly get = (): ModelsSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  load(): Promise<void> {
    this.loading ??= this.readState();
    return this.loading;
  }

  download(id: string): Promise<DownloadOutcome> {
    const model = this.find(id);
    if (!model || this.active) return Promise.resolve('refused');
    const previous = this.lastRun;
    const job: Job = { model, controller: new AbortController(), done: Promise.resolve('cancelled') };
    this.active = job;
    job.done = this.run(job, previous);
    this.lastRun = job.done;
    return job.done;
  }

  async cancel(id: string): Promise<void> {
    const job = this.active;
    if (job?.model.id !== id) return;
    this.active = null;
    job.controller.abort();
    if (isUnderWay(this.snapshot.models[id])) this.setStatus(id, ABSENT);
    await job.done;
  }

  async remove(id: string): Promise<void> {
    const model = this.find(id);
    if (!model) return;
    await this.load();
    await this.cancel(id);
    if (this.active?.model.id === id) return;
    this.files.remove(this.installedUri(model));
    this.setStatus(id, ABSENT);
    if (this.snapshot.selected === id || this.snapshot.missing === id) await this.saveSelected(null);
  }

  async select(id: string): Promise<boolean> {
    await this.load();
    const model = this.find(id);
    if (!model || this.snapshot.models[id]?.state !== 'installed') return false;
    if (!this.onDisk(model)) {
      this.setStatus(id, ABSENT);
      return false;
    }
    await this.persist(id);
    if (this.snapshot.models[id]?.state !== 'installed') return false;
    this.apply({ ...this.snapshot, selected: id, missing: null });
    return true;
  }

  async resolveSelected(): Promise<SelectedModel | 'missing' | null> {
    await this.load();
    const model = this.find(this.snapshot.selected);
    if (!model) return this.snapshot.missing ? 'missing' : null;
    if (this.onDisk(model)) return { model, path: this.installedUri(model) };
    this.apply({ ...this.snapshot, selected: null, missing: model.id, models: { ...this.snapshot.models, [model.id]: ABSENT } });
    return 'missing';
  }

  private find(id: string | null): SpeechModel | undefined {
    return this.catalog.find((model) => model.id === id);
  }

  private installedUri(model: SpeechModel): string {
    return this.files.installedUri(installedFile(model).file);
  }

  private onDisk(model: SpeechModel): boolean {
    try {
      return this.files.size(this.installedUri(model)) === installedFile(model).bytes;
    } catch {
      return false;
    }
  }

  private async readState(): Promise<void> {
    const raw = await this.storage.getItem(VOICE_MODELS_KEY).catch(() => null);
    try {
      this.files.clearParts();
    } catch {
    }
    for (const model of this.catalog) if (model.unpacked) this.discard(() => `${this.installedUri(model)}.part`);
    const models = Object.fromEntries(
      this.catalog.map((model): [string, ModelStatus] => [model.id, this.onDisk(model) ? { state: 'installed' } : ABSENT]),
    );
    const stored = this.find(readSelected(raw))?.id ?? null;
    const installed = stored !== null && models[stored]?.state === 'installed';
    this.apply({ loaded: true, selected: installed ? stored : null, missing: installed ? null : stored, models });
  }

  private async run(job: Job, previous: Promise<unknown>): Promise<DownloadOutcome> {
    const { model, controller } = job;
    const { signal } = controller;
    await this.load();
    if (signal.aborted) return 'cancelled';
    if (this.onDisk(model)) {
      this.active = null;
      this.setStatus(model.id, { state: 'installed' });
      return 'refused';
    }
    this.setStatus(model.id, { state: 'downloading', received: 0, total: model.bytes });
    await previous;
    if (signal.aborted) return 'cancelled';

    const part = this.files.partUri(`${model.file}.${++this.attempts}.part`);
    const failure = await this.fetchAndInstall(job, part);
    this.discard(() => part);
    if (signal.aborted || failure) this.discard(() => this.installedUri(model));
    if (signal.aborted) return 'cancelled';
    this.active = null;
    this.setStatus(model.id, failure ? { state: 'failed', reason: failure } : { state: 'installed' });
    if (!failure && this.snapshot.selected === null) await this.saveSelected(model.id).catch(() => undefined);
    return failure ? 'failed' : 'installed';
  }

  private async fetchAndInstall({ model, controller: { signal } }: Job, part: string): Promise<FailureReason | null> {
    const free = this.freeBytes();
    if (free !== null && free < requiredBytes(model)) return 'space';

    let notified = this.now();
    const onProgress = (received: number) => {
      const now = this.now();
      if (signal.aborted || this.snapshot.models[model.id]?.state !== 'downloading') return;
      if (now - notified < PROGRESS_INTERVAL_MS) return;
      notified = now;
      this.setStatus(model.id, { state: 'downloading', received: Math.min(received, model.bytes), total: model.bytes });
    };
    try {
      await this.files.download(model.url, part, { signal, onProgress });
    } catch {
      return this.ranOutOfSpace(model, part) ? 'space' : 'network';
    }
    if (signal.aborted) return null;

    this.setStatus(model.id, { state: 'verifying' });
    try {
      if (this.files.size(part) !== model.bytes) return 'checksum';
      if ((await untilAborted(this.files.sha256(part), signal)) !== model.sha256) return 'checksum';
      if (signal.aborted) return null;
      if (!(await this.putInPlace(model, part))) return 'checksum';
      return this.onDisk(model) ? null : 'storage';
    } catch {
      return this.lacksRoomToUnpack(model) ? 'space' : 'storage';
    }
  }

  private async putInPlace(model: SpeechModel, part: string): Promise<boolean> {
    if (model.unpacked) {
      this.setStatus(model.id, { state: 'unpacking' });
      return this.files.unpack(part, model.unpacked);
    }
    await this.files.install(part, model.file);
    return true;
  }

  private lacksRoomToUnpack({ unpacked }: SpeechModel): boolean {
    const free = this.freeBytes();
    return !!unpacked && free !== null && free < unpacked.bytes;
  }

  private freeBytes(): number | null {
    try {
      return this.files.freeBytes();
    } catch {
      return null;
    }
  }

  private ranOutOfSpace(model: SpeechModel, part: string): boolean {
    try {
      const free = this.freeBytes();
      return free !== null && free < model.bytes - (this.files.size(part) ?? 0);
    } catch {
      return false;
    }
  }

  private discard(uri: () => string): void {
    try {
      this.files.remove(uri());
    } catch {
    }
  }

  private setStatus(id: string, status: ModelStatus): void {
    this.apply({ ...this.snapshot, models: { ...this.snapshot.models, [id]: status } });
  }

  private saveSelected(selected: string | null): Promise<void> {
    this.apply({ ...this.snapshot, selected, missing: null });
    return this.persist(selected);
  }

  private persist(selected: string | null): Promise<void> {
    const save = this.saving.then(() => this.storage.setItem(VOICE_MODELS_KEY, JSON.stringify({ selected })));
    this.saving = save.catch(() => undefined);
    return save;
  }

  private apply(next: ModelsSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
