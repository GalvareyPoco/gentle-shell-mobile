import type { DictationEngine, DictationNotice, DictationSink, DictationState } from '../dictation';
import type { ModelStore, SelectedModel } from '../models/store';
import type { DictationRecorder, EndReason } from './recorder';
import { ModelLoadError, type SpeechSession, type Transcriber } from './transcriber';

export interface LocalDictationOptions {
  recorder: DictationRecorder;
  transcriber: Pick<Transcriber, 'open'>;
  permission(): Promise<boolean | 'late'>;
  models: Pick<ModelStore, 'resolveSelected'>;
  language(): string;
  sink: DictationSink;
  onLevel(level: number): void;
}

const SILENT_PEAK = 0.005;

const RECORDER_NOTICE: Record<string, DictationNotice> = {
  ERR_PERMISSION: 'denied',
  ERR_BUSY: 'busy',
  ERR_CAPTURE: 'capture',
};

function recorderNotice(error: unknown): DictationNotice {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  return RECORDER_NOTICE[code] ?? 'failed';
}

export class LocalDictation implements DictationEngine {
  private current: DictationState = 'idle';
  private session = 0;
  private capturing = false;
  private microphone: Promise<unknown> = Promise.resolve();
  private subscriptions: { remove(): void }[] = [];
  private speech: SpeechSession | null = null;

  constructor(private readonly options: LocalDictationOptions) {}

  get state(): DictationState {
    return this.current;
  }

  toggle(): void {
    if (this.current === 'idle') void this.start();
    else if (this.current === 'listening') this.stop();
    else if (this.current === 'starting') this.cancel();
  }

  stop(): void {
    if (this.current === 'listening' && this.speech) void this.transcribe(this.speech);
  }

  cancel(): void {
    if (this.current === 'idle') return;
    this.release();
    this.options.sink.drop();
  }

  release(): void {
    if (this.current === 'idle') return;
    this.close();
    this.set('idle');
  }

  async download(): Promise<void> {}

  clearNotice(): void {
    if (this.current === 'idle') this.options.sink.notice(null);
  }

  private set(state: DictationState): void {
    this.current = state;
    this.options.sink.state(state);
  }

  private unsubscribe(): void {
    for (const subscription of this.subscriptions.splice(0)) subscription.remove();
  }

  private close(): void {
    this.session++;
    this.unsubscribe();
    if (this.capturing) this.microphone = this.options.recorder.abort().catch(() => undefined);
    this.capturing = false;
    this.speech?.end();
    this.speech = null;
  }

  private refuse(notice: DictationNotice): void {
    this.close();
    this.options.sink.notice(notice);
    this.options.sink.drop();
    this.set('idle');
  }

  private async start(): Promise<void> {
    const id = ++this.session;
    const stale = () => id !== this.session;
    const { models, permission, recorder, sink, transcriber } = this.options;
    this.set('starting');
    sink.notice(null);
    const chosen = await models.resolveSelected().catch((): 'missing' => 'missing');
    if (stale()) return;
    if (!chosen || chosen === 'missing') return this.refuse('voice-model-missing');
    const granted = await permission();
    if (stale()) return;
    if (granted !== true) return this.refuse(granted === 'late' ? 'failed' : 'denied');
    await this.microphone;
    if (stale()) return;

    let early: EndReason | null = null;
    this.subscriptions.push(
      recorder.onEnded((reason) => {
        if (stale()) return;
        if (this.capturing) this.onEnded(reason);
        else early = reason;
      }),
      recorder.onLevel((level) => {
        if (!stale() && this.current === 'listening') this.options.onLevel(level);
      }),
    );
    const opened = recorder.start().then(() => {
      if (stale()) return recorder.abort();
      this.capturing = true;
    });
    this.microphone = opened.catch(() => undefined);
    try {
      await opened;
    } catch (error) {
      if (!stale()) this.refuse(recorderNotice(error));
      return;
    }
    if (stale()) return;
    this.listen(id, transcriber, chosen);
    if (early) this.onEnded(early);
  }

  private listen(id: number, transcriber: LocalDictationOptions['transcriber'], { model, path }: SelectedModel): void {
    const speech = transcriber.open({ id: model.id, engine: model.engine, path });
    this.speech = speech;
    this.set('listening');
    speech.ready.catch(() => {
      if (id === this.session && this.current === 'listening') this.refuse('voice-model-failed');
    });
  }

  private onEnded(reason: EndReason): void {
    if (reason === 'failed') this.refuse('capture');
    else this.stop();
  }

  private async transcribe(speech: SpeechSession): Promise<void> {
    const id = this.session;
    const { recorder, language, sink } = this.options;
    this.capturing = false;
    this.unsubscribe();
    const stopped = recorder.stop();
    this.microphone = stopped.catch(() => undefined);
    this.set('transcribing');

    const outcome = await stopped.then(
      async (recording): Promise<{ text: string } | { notice: DictationNotice }> => {
        try {
          if (id !== this.session || recording.peak < SILENT_PEAK) return { text: '' };
          const text = await speech.transcribe(recording.uri, language());
          return text === null ? { notice: 'failed' } : { text };
        } catch (error) {
          return { notice: error instanceof ModelLoadError ? 'voice-model-failed' : 'failed' };
        } finally {
          recorder.discard(recording.uri);
        }
      },
      (error: unknown) => ({ notice: recorderNotice(error) }),
    );
    if (id !== this.session) return;
    if ('notice' in outcome) return this.refuse(outcome.notice);
    if (!outcome.text) return this.refuse('no-speech');
    this.close();
    sink.done(outcome.text);
    sink.notice(null);
    this.set('idle');
  }
}
