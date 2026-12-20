import type { ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';

import { hasLocale, localeCandidates, recognizerLocales, type RecognizerKind, type RecognizerLocales } from './locale';
import type { RecognizerEvents, RecognizerModule } from './native';

export type DictationState = 'idle' | 'starting' | 'listening' | 'stopping';

export const SYSTEM_ANSWER_MS = 8_000;

function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export type DictationNotice =
  | 'denied'
  | 'on-device-unavailable'
  | 'on-device-language'
  | 'on-device-download'
  | 'model-missing'
  | 'no-words'
  | 'downloading'
  | 'downloaded'
  | 'download-scheduled'
  | 'download-dialog'
  | 'download-failed'
  | 'no-speech'
  | 'network'
  | 'language'
  | 'busy'
  | 'capture'
  | 'failed';

export interface NoticeDetail {
  language?: string;
  download?: string;
  network?: boolean;
}

export interface DictationSink {
  state(state: DictationState): void;
  live(text: string): void;
  done(text: string): void;
  drop(): void;
  notice(notice: DictationNotice | null, detail?: NoticeDetail): void;
}

export interface DictationOptions {
  module: RecognizerModule;
  onDevice: boolean;
  /**
   * iOS: its locale lists don't say which on-device models exist (installed equals supported), so
   * only the start for a locale tells, refusing with `not-allowed` when that locale has none.
   */
  ios?: boolean;
  networkAllowed(): Promise<boolean>;
  language(): string;
  sink: DictationSink;
}

const NOTICE: Partial<Record<ExpoSpeechRecognitionErrorCode, DictationNotice>> = {
  network: 'network',
  'language-not-supported': 'language',
  busy: 'busy',
  'too-many-requests': 'busy',
  'audio-capture': 'capture',
  'not-allowed': 'denied',
};

export class Dictation {
  private current: DictationState = 'idle';
  private session = 0;
  private subscriptions: { remove(): void }[] = [];
  private finals: string[] = [];
  private partial = '';
  private onDeviceNow = false;
  private attempt: { tags: string[]; index: number; known: RecognizerLocales | null; wanted: string } | null = null;
  private heard = false;
  private readonly locales = new Map<RecognizerKind, Promise<RecognizerLocales | null>>();
  private detail: NoticeDetail | null = null;

  constructor(private readonly options: DictationOptions) {}

  get state(): DictationState {
    return this.current;
  }

  toggle(): void {
    if (this.current === 'idle') void this.start();
    else if (this.current === 'listening') this.stop();
    else if (this.current === 'starting') this.cancel();
  }

  stop(): void {
    if (this.current !== 'listening') return;
    this.set('stopping');
    try {
      this.options.module.stop();
    } catch {
      this.finish(null);
    }
  }

  cancel(): void {
    if (this.current === 'idle') return;
    this.end();
    this.options.sink.drop();
  }

  release(): void {
    if (this.current === 'idle') return;
    this.end();
  }

  private set(state: DictationState) {
    this.current = state;
    this.options.sink.state(state);
  }

  private end() {
    this.session++;
    this.unsubscribe();
    if (this.current === 'listening' || this.current === 'stopping') {
      try {
        this.options.module.abort();
      } catch {
      }
    }
    this.set('idle');
  }

  private unsubscribe() {
    for (const s of this.subscriptions.splice(0)) s.remove();
  }

  private text(): string {
    return [...this.finals, this.partial.trim()].filter(Boolean).join(' ');
  }

  /** The notice's download button (Android): fetch the model it names. Only ever on a tap. */
  async download(): Promise<void> {
    const locale = this.detail?.download;
    const fetch = this.options.module.androidTriggerOfflineModelDownload;
    if (!locale || typeof fetch !== 'function' || this.current !== 'idle') return;
    const detail = { language: locale };
    this.notify('downloading', detail);
    let next: DictationNotice = 'download-failed';
    try {
      const answer = await fetch.call(this.options.module, { locale });
      next = answer?.status === 'download_success' ? 'downloaded' : answer?.status === 'opened_dialog' ? 'download-dialog' : 'download-scheduled';
    } catch {
      next = 'download-failed';
    }
    this.locales.clear();
    if (this.current === 'idle') this.notify(next, detail);
  }

  clearNotice(): void {
    if (this.current === 'idle') this.notify(null);
  }

  private notify(notice: DictationNotice | null, detail?: NoticeDetail) {
    this.detail = notice ? (detail ?? null) : null;
    this.options.sink.notice(notice, detail);
  }

  private canDownload(): boolean {
    return typeof this.options.module.androidTriggerOfflineModelDownload === 'function';
  }

  private known(kind: RecognizerKind): Promise<RecognizerLocales | null> {
    let asked = this.locales.get(kind);
    if (!asked) {
      asked = recognizerLocales(this.options.module, kind, SYSTEM_ANSWER_MS);
      this.locales.set(kind, asked);
    }
    return asked;
  }

  private async start(): Promise<void> {
    const id = ++this.session;
    this.set('starting');
    this.notify(null);
    const allowed = await within(this.options.networkAllowed().catch(() => false), SYSTEM_ANSWER_MS, false);
    if (id !== this.session) return;
    const wanted = this.options.language();
    if (!this.options.onDevice) {
      if (!allowed) return this.refuse('on-device-unavailable');
      return this.startNetwork(id, wanted);
    }
    const known = await this.known('on-device');
    if (id !== this.session) return;
    if (!known) return this.listen(id, true, { tags: [wanted], index: 0, known: null, wanted });
    const { installed } = localeCandidates(wanted, known);
    if (installed.length) return this.listen(id, true, { tags: installed, index: 0, known, wanted });
    return this.onDeviceExhausted(id, allowed, known, wanted);
  }

  /** `modelMissing`: iOS refused on-device recognition for the locales tried (no dictation model there). */
  private onDeviceExhausted(id: number, allowed: boolean, known: RecognizerLocales | null, wanted: string, modelMissing = false): Promise<void> | void {
    if (allowed) return this.startNetwork(id, wanted);
    if (modelMissing) return this.refuse('on-device-download', { language: wanted, network: true });
    if (!known) return this.refuse('on-device-language', { network: true });
    const { downloadable } = localeCandidates(wanted, known);
    const first = downloadable[0];
    if (first && this.canDownload()) return this.refuse('model-missing', { language: first, download: first });
    return this.refuse('on-device-language', { language: wanted, network: true });
  }

  private async startNetwork(id: number, wanted: string): Promise<void> {
    const known = await this.known('network');
    if (id !== this.session) return;
    const best = known ? localeCandidates(wanted, known) : null;
    const tag = best ? (best.installed[0] ?? best.downloadable[0] ?? wanted) : wanted;
    return this.listen(id, false, { tags: [tag], index: 0, known, wanted });
  }

  private async listen(id: number, onDevice: boolean, attempt: NonNullable<Dictation['attempt']>): Promise<void> {
    const { module } = this.options;
    let granted: boolean | 'late' = false;
    try {
      // Ask only when not granted yet: on Android a request for a permission already granted can
      // open and close the system's dialog without ever answering.
      const current = await within(Promise.resolve(onDevice ? module.getMicrophonePermissionsAsync?.() : module.getPermissionsAsync?.()), SYSTEM_ANSWER_MS, undefined);
      granted = current?.granted ?? false;
      if (!granted) {
        const asked = (onDevice ? module.requestMicrophonePermissionsAsync() : module.requestPermissionsAsync()).then((a) => a.granted);
        granted = await within<boolean | 'late'>(asked, SYSTEM_ANSWER_MS, 'late');
      }
    } catch {
      granted = false;
    }
    if (id !== this.session) return;
    if (granted === 'late') return this.refuse('failed');
    if (!granted) return this.refuse('denied');
    this.unsubscribe();
    this.finals = [];
    this.partial = '';
    this.onDeviceNow = onDevice;
    this.attempt = attempt;
    this.heard = false;
    const on = <K extends keyof RecognizerEvents>(event: K, listener: (e: RecognizerEvents[K]) => void) =>
      this.subscriptions.push(module.addListener(event, (e) => id === this.session && listener(e)));
    on('result', (e) => this.onResult(e));
    on('error', (e) => this.onError(e));
    on('end', () => this.finish(null));
    on('speechstart', () => (this.heard = true));
    on('speechend', () => (this.heard = true));
    try {
      module.start({ lang: attempt.tags[attempt.index] ?? attempt.wanted, interimResults: true, continuous: true, requiresOnDeviceRecognition: onDevice, addsPunctuation: true });
    } catch {
      this.unsubscribe();
      return this.refuse('failed');
    }
    this.set('listening');
  }

  private refuse(notice: DictationNotice, detail?: NoticeDetail) {
    this.session++;
    this.notify(notice, detail);
    this.options.sink.drop();
    this.set('idle');
  }

  private onResult(e: RecognizerEvents['result']) {
    const heard = (e.results[0]?.transcript ?? '').trim();
    if (e.isFinal) {
      if (heard) this.finals.push(heard);
      this.partial = '';
    } else {
      this.partial = heard;
    }
    this.options.sink.live(this.text());
  }

  private onError(e: RecognizerEvents['error']) {
    if (e.error === 'aborted') return;
    if (e.error === 'no-speech' || e.error === 'speech-timeout') return this.finish(null);
    // On-device recognition that can't take this language (iOS answers `not-allowed` once the
    // microphone is granted; Android `language-not-supported`).
    if (this.onDeviceNow && (e.error === 'language-not-supported' || e.error === 'not-allowed') && !this.text()) {
      void this.nextOnDevice(e.error);
      return;
    }
    this.finish(NOTICE[e.error] ?? 'failed');
  }

  private async nextOnDevice(error: ExpoSpeechRecognitionErrorCode): Promise<void> {
    const attempt = this.attempt!;
    const id = ++this.session;
    this.unsubscribe();
    this.set('starting');
    if (attempt.index + 1 < attempt.tags.length) return this.listen(id, true, { ...attempt, index: attempt.index + 1 });
    const allowed = await within(this.options.networkAllowed().catch(() => false), SYSTEM_ANSWER_MS, false);
    if (id !== this.session) return;
    return this.onDeviceExhausted(id, allowed, attempt.known, attempt.wanted, !!this.options.ios && error === 'not-allowed');
  }

  private noWords(): NoticeDetail {
    const attempt = this.attempt;
    const language = attempt?.tags[attempt.index] ?? attempt?.wanted ?? '';
    const installed = !!attempt?.known && hasLocale(attempt.known.installed, language);
    return this.onDeviceNow && this.canDownload() && !installed ? { language, download: language } : { language };
  }

  private finish(notice: DictationNotice | null) {
    if (this.current === 'idle') return;
    const text = this.text();
    this.session++;
    this.unsubscribe();
    const { sink } = this.options;
    if (text) sink.done(text);
    else sink.drop();
    if (notice || text || !this.heard) this.notify(notice ?? (text ? null : 'no-speech'));
    else this.notify('no-words', this.noWords());
    this.set('idle');
  }
}
