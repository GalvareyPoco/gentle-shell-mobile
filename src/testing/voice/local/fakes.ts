import type { DictationState } from '../../../voice/dictation';
import type { EndReason } from '../../../voice/local/recorder';
import type { SpeechContext, TranscriptResult } from '../../../voice/local/transcriber';

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

export class FakeRecorder {
  readonly log: string[] = [];
  readonly files = new Set<string>();
  readonly listeners = new Set<(reason: EndReason) => void>();
  readonly levelListeners = new Set<(level: number) => void>();
  capturing = false;
  asked = 0;
  answer: () => Promise<boolean> = async () => true;
  peak = 0.5;
  startGate: Promise<void> | null = null;
  startError: { code: string } | null = null;
  stopError: { code: string } | null = null;
  private count = 0;
  private current = '';

  permission = () => {
    this.asked++;
    return this.answer();
  };
  clean = async () => {
    for (const uri of this.files) if (uri !== this.current) this.files.delete(uri);
  };
  start = async () => {
    this.log.push('start');
    await this.startGate;
    if (this.startError) throw this.startError;
    if (this.capturing) throw Object.assign(new Error(), { code: 'ERR_BUSY' });
    this.capturing = true;
    this.current = `file:///cache/${++this.count}.wav`;
    this.files.add(this.current);
  };
  stop = async () => {
    this.log.push('stop');
    this.capturing = false;
    if (this.stopError) {
      this.files.delete(this.current);
      throw this.stopError;
    }
    return { uri: this.current, durationMs: 1000, peak: this.peak };
  };
  abort = async () => {
    this.log.push('abort');
    this.capturing = false;
    this.files.delete(this.current);
  };
  discard = (uri: string) => {
    this.log.push('discard');
    this.files.delete(uri);
  };
  onEnded = (listener: (reason: EndReason) => void) => {
    this.listeners.add(listener);
    return { remove: () => void this.listeners.delete(listener) };
  };
  onLevel = (listener: (level: number) => void) => {
    this.levelListeners.add(listener);
    return { remove: () => void this.levelListeners.delete(listener) };
  };
  level(level: number, listeners = [...this.levelListeners]) {
    for (const listener of listeners) listener(level);
  }
  end(reason: EndReason) {
    for (const listener of [...this.listeners]) listener(reason);
  }
}

export class FakeSpeech {
  readonly log: string[] = [];
  readonly jobs: { uri: string; options: unknown; end: Deferred<TranscriptResult>; stops: number }[] = [];
  loadGate: Promise<void> | null = null;
  loadError: Error | null = null;

  load = async (model: { id: string; path: string }): Promise<SpeechContext> => {
    this.log.push(`load ${model.id}`);
    await this.loadGate;
    if (this.loadError) throw this.loadError;
    let running = 0;
    return {
      transcribe: (uri, options) => {
        const end = deferred<TranscriptResult>();
        const job = { uri, options, end, stops: 0 };
        this.jobs.push(job);
        running++;
        this.log.push('transcribe');
        const promise = end.promise.finally(() => {
          running--;
        });
        promise.catch(() => undefined);
        return {
          promise,
          stop: async () => {
            job.stops++;
          },
        };
      },
      release: async () => {
        this.log.push(running ? `release ${model.id} WHILE RUNNING` : `release ${model.id}`);
      },
    };
  };

  answer(result: string, segments?: string[]) {
    this.jobs[this.jobs.length - 1]!.end.resolve({ result, isAborted: false, segments: segments?.map((text) => ({ text })) });
  }
  aborted() {
    this.jobs[this.jobs.length - 1]!.end.resolve({ result: 'half a', isAborted: true });
  }
}

export class FakeSink {
  readonly log: string[] = [];
  readonly notices: (string | null)[] = [];
  state = (state: DictationState) => void this.log.push(state);
  done = (text: string) => void this.log.push(`done ${text}`);
  notice = (notice: string | null) => void this.notices.push(notice);
}
