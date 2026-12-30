import { MemoryStorage, type KeyValueStorage } from '../../machines/store';
import type { AppRelease } from '../../updates/appRelease';
import { AppInstaller, type InstallerNative } from '../../updates/installer';

type Said<K extends 'download' | 'prepare' | 'confirm'> = Awaited<ReturnType<InstallerNative[K]>>;

export const RELEASE: AppRelease = {
  version: '0.1.6',
  notes: '',
  notesCut: false,
  apk: { abi: 'arm64-v8a', name: 'gentle-shell-mobile-0.1.6-arm64-v8a.apk', sha256: 'a1'.repeat(32), size: 77723605 },
};

export class FakeInstallerNative implements InstallerNative {
  calls: string[] = [];
  allowed = true;
  opensSettings = true;
  kept = false;
  prepared: Said<'prepare'> = 'ready';
  private readonly downloads: ((said: Said<'download'>) => void)[] = [];
  private readonly confirms: ((said: Said<'confirm'>) => void)[] = [];
  private readonly listeners = new Set<(event: { done: number }) => void>();

  private say(name: string, ...order: unknown[]): void {
    this.calls.push([name, ...order].map(String).join(' '));
  }
  clean = async (version: string | null, abi: string | null, size: number | null, sha256: string | null) => {
    this.say('clean', ...(version === null ? [] : [version, abi, size, sha256?.slice(0, 4)]));
    return version !== null && this.kept;
  };
  download = (version: string, abi: string, size: number, sha256: string) => {
    this.say('download', version, abi, size, sha256.slice(0, 4));
    return new Promise<Said<'download'>>((resolve) => this.downloads.push(resolve));
  };
  cancel = async () => {
    this.say('cancel');
    this.end('cancelled');
  };
  canInstall = () => this.allowed;
  askToAllow = async () => {
    this.say('askToAllow');
    return this.opensSettings;
  };
  prepare = async (version: string) => {
    this.say('prepare', version);
    return this.prepared;
  };
  confirm = () => {
    this.say('confirm');
    return new Promise<Said<'confirm'>>((resolve) => this.confirms.push(resolve));
  };
  addListener = (_event: 'onProgress', listener: (event: { done: number }) => void) => {
    this.listeners.add(listener);
    return { remove: () => void this.listeners.delete(listener) };
  };

  get listening(): number {
    return this.listeners.size;
  }
  progress(done: number): void {
    for (const listener of [...this.listeners]) listener({ done });
  }
  end(said: Said<'download'>): void {
    this.downloads.shift()?.(said);
  }
  answer(said: Said<'confirm'>): void {
    this.confirms.shift()?.(said);
  }
}

export interface FakeInstaller {
  native: FakeInstallerNative;
  installer: AppInstaller;
  storage: KeyValueStorage;
  work: { dictating: boolean; sending: boolean; saves: boolean };
  clock: { now: number };
  foreground(active: boolean): void;
}

export function fakeInstaller({ native = new FakeInstallerNative(), storage = new MemoryStorage(), clock = { now: Date.UTC(2026, 11, 28, 9) } }: Partial<Pick<FakeInstaller, 'native' | 'storage' | 'clock'>> = {}): FakeInstaller {
  const listeners = new Set<(active: boolean) => void>();
  const work = { dictating: false, sending: false, saves: true };
  const installer = new AppInstaller({
    native,
    storage,
    work: {
      save: async () => {
        native.calls.push('save');
        if (!work.saves) throw new Error('disk full');
      },
      dictating: () => work.dictating,
      sending: () => work.sending,
    },
    now: () => clock.now,
    onForeground: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  });
  return { native, installer, storage, work, clock, foreground: (active) => [...listeners].forEach((tell) => tell(active)) };
}
