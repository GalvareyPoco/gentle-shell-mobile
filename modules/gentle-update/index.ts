import { loadOptionalNative } from '../optionalNative';

export interface InstalledApp {
  version: string;
  certificates: string[];
  abis: string[];
}

export type DownloadRefusal = 'release' | 'busy' | 'cancelled' | 'network' | 'host' | 'size' | 'digest' | 'space' | 'storage' | 'failed';
export type FileRefusal = 'unreadable' | 'package' | 'certificate' | 'debuggable' | 'version';
export type PrepareRefusal = 'release' | 'busy' | 'missing' | 'digest' | 'space' | 'permission' | 'failed';
export type InstallAnswer = 'installed' | 'cancelled' | 'permission' | 'missing' | 'blocked' | 'conflict' | 'incompatible' | 'invalid' | 'space' | 'failed';

export interface GentleUpdateModule {
  installed(): InstalledApp;
  clean(version: string | null, abi: string | null, size: number | null, sha256: string | null): Promise<boolean>;
  download(version: string, abi: string, size: number, sha256: string): Promise<'done' | DownloadRefusal | FileRefusal>;
  cancel(): Promise<void>;
  canInstall(): boolean;
  askToAllow(): Promise<boolean>;
  prepare(version: string, abi: string, size: number, sha256: string): Promise<'ready' | PrepareRefusal | FileRefusal>;
  confirm(): Promise<InstallAnswer>;
  addListener(event: 'onProgress', listener: (event: { done: number }) => void): { remove(): void };
}

export function loadUpdateModule(): GentleUpdateModule | null {
  return loadOptionalNative<GentleUpdateModule>('GentleUpdate');
}
