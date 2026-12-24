export type DictationState = 'idle' | 'starting' | 'listening' | 'transcribing';

export type DictationNotice = 'denied' | 'no-speech' | 'busy' | 'capture' | 'voice-model-failed' | 'failed';

export interface DictationSink {
  state(state: DictationState): void;
  done(text: string): void;
  notice(notice: DictationNotice | null): void;
}
