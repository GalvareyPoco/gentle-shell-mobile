import type { ExpoSpeechRecognitionErrorEvent, ExpoSpeechRecognitionOptions, ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition';

import { loadOptionalNative } from '../../modules/optionalNative';

export interface PermissionAnswer {
  granted: boolean;
  canAskAgain?: boolean;
}

export interface RecognizerEvents {
  result: ExpoSpeechRecognitionResultEvent;
  error: ExpoSpeechRecognitionErrorEvent;
  end: null;
  /** The recognizer hears speech begin / end (Android; it may still return no words). */
  speechstart: null;
  speechend: null;
  nomatch: null;
}

export interface RecognizerModule {
  isRecognitionAvailable(): boolean;
  supportsOnDeviceRecognition(): boolean;
  requestPermissionsAsync(): Promise<PermissionAnswer>;
  requestMicrophonePermissionsAsync(): Promise<PermissionAnswer>;
  getPermissionsAsync?(): Promise<PermissionAnswer>;
  getMicrophonePermissionsAsync?(): Promise<PermissionAnswer>;
  start(options: ExpoSpeechRecognitionOptions): void;
  stop(): void;
  abort(): void;
  getSupportedLocales?(options: { androidRecognitionServicePackage?: string }): Promise<{ locales: string[]; installedLocales: string[] }>;
  getDefaultRecognitionService?(): { packageName: string };
  androidTriggerOfflineModelDownload?(options: { locale: string }): Promise<{ status: 'download_success' | 'opened_dialog' | 'download_scheduled'; message: string }>;
  addListener<K extends keyof RecognizerEvents>(event: K, listener: (event: RecognizerEvents[K]) => void): { remove(): void };
}

export function loadRecognizer(): RecognizerModule | null {
  return loadOptionalNative<RecognizerModule>('ExpoSpeechRecognition');
}
