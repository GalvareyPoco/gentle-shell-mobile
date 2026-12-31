import { loadOptionalNative } from '../optionalNative';

export type TinyAsrErrorCode =
  | 'ERR_MODEL'
  | 'ERR_AUDIO'
  | 'ERR_LANGUAGE'
  | 'ERR_BUSY'
  | 'ERR_RELEASED'
  | 'ERR_ENGINE'
  | 'ERR_GZIP'
  | 'ERR_STORAGE';

export type TinyAsrContext = number;

export type TinyAsrTranscription =
  | { stopped: false; text: string; language: string }
  | { stopped: false; text: ''; language: null }
  | { stopped: true };

export interface FileFacts {
  bytes: number;
  sha256: string;
}

export type UnpackOutcome =
  | { outcome: 'installed'; written: FileFacts }
  | { outcome: 'mismatch-and-removed'; written: FileFacts };

export interface GentleTinyAsrModule {
  load(modelPath: string): Promise<TinyAsrContext>;
  transcribe(context: TinyAsrContext, wavPath: string, languages: string[]): Promise<TinyAsrTranscription>;
  stop(context: TinyAsrContext): Promise<void>;
  release(context: TinyAsrContext): Promise<void>;
  unpack(gzipPath: string, destinationPath: string, installOnlyIf: FileFacts): Promise<UnpackOutcome>;
}

export function loadTinyAsr(): GentleTinyAsrModule | null {
  return loadOptionalNative<GentleTinyAsrModule>('GentleTinyasr');
}
