import { loadOptionalNative } from '../optionalNative';

export interface Recording {
  uri: string;
  durationMs: number;
  peak: number;
}

export interface DeviceHardware {
  totalMemory: number | null;
  cores: number | null;
  arch: 'arm64' | 'x86_64' | 'other';
  lowRam: boolean;
}

export interface MicrophonePermission {
  granted: boolean;
  canAskAgain: boolean;
}

export interface GentleRecorderModule {
  getPermission(): Promise<MicrophonePermission>;
  requestPermission(): Promise<MicrophonePermission>;
  start(): Promise<void>;
  stop(): Promise<Recording>;
  abort(): Promise<void>;
  clean(): Promise<void>;
  hardware(): DeviceHardware;
  modelsDirectory(): string;
  installModel(fromUri: string, name: string): Promise<string>;
  addListener(event: 'onLevel', listener: (e: { level: number }) => void): { remove(): void };
  addListener(event: 'onEnded', listener: (e: { reason: 'interrupted' | 'limit' | 'failed' }) => void): { remove(): void };
}

export function loadRecorder(): GentleRecorderModule | null {
  return loadOptionalNative<GentleRecorderModule>('GentleRecorder');
}
