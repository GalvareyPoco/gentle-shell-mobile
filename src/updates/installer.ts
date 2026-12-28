import { AppState } from 'react-native';

import type { DownloadRefusal, FileRefusal, GentleUpdateModule, InstallAnswer, PrepareRefusal } from '../../modules/gentle-update';
import type { KeyValueStorage } from '../machines/store';
import type { AppRelease } from './appRelease';

export const RESUME_KEY = 'gentle-shell-mobile/updates/install/v1';
export const RESUME_MS = 10 * 60 * 1000;
export const ANSWER_MS = 3000;

export type InstallerNative = Omit<GentleUpdateModule, 'installed'>;
export type Failure = Exclude<DownloadRefusal | FileRefusal | PrepareRefusal | InstallAnswer, 'cancelled' | 'permission' | 'installed' | 'release' | 'busy'>;
export type HeldBack = 'dictating' | 'sending';

export type InstallStep =
  | { kind: 'none' }
  | { kind: 'downloading'; done: number }
  | { kind: 'checking' }
  | { kind: 'ready'; why: 'cancelled' | HeldBack | null }
  | { kind: 'permission'; refused: boolean }
  | { kind: 'opening' }
  | { kind: 'failed'; reason: Failure; kept: boolean };

export interface WorkUnderWay {
  flush(): Promise<void>;
  dictating(): boolean;
  sending(): boolean;
}

export interface AppInstallerOptions {
  native: InstallerNative;
  storage: KeyValueStorage;
  work: WorkUnderWay;
  now?: () => number;
  onForeground?: (listener: (active: boolean) => void) => () => void;
}

export interface InstallView {
  version: string | null;
  step: InstallStep;
}

const NONE: InstallStep = { kind: 'none' };

const FAILURES: ReadonlySet<string> = new Set<Failure>([
  'network',
  'host',
  'size',
  'digest',
  'space',
  'storage',
  'unreadable',
  'package',
  'certificate',
  'debuggable',
  'version',
  'missing',
  'blocked',
  'conflict',
  'incompatible',
  'invalid',
  'failed',
]);
const KEEPS_FILE: ReadonlySet<Failure> = new Set<Failure>(['space', 'blocked', 'failed']);

const failureOf = (said: string): Failure => (FAILURES.has(said) ? (said as Failure) : 'failed');

function savedFor(raw: string | null, now: number): string | null {
  try {
    const saved: unknown = JSON.parse(raw || 'null');
    const [version, at] = Array.isArray(saved) ? (saved as unknown[]) : [];
    return typeof version === 'string' && typeof at === 'number' && now >= at && now - at <= RESUME_MS ? version : null;
  } catch {
    return null;
  }
}

function appForeground(listener: (active: boolean) => void): () => void {
  const watch = AppState.addEventListener('change', (state) => listener(state === 'active'));
  return () => watch.remove();
}

export class AppInstaller {
  private shown: InstallView = { version: null, step: NONE };
  private turn = 0;
  private begun: Promise<void> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private stopWaiting: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly native: InstallerNative;
  private readonly now: () => number;

  constructor(private readonly options: AppInstallerOptions) {
    this.native = options.native;
    this.now = options.now ?? Date.now;
  }

  view = (): InstallView => this.shown;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  stepOf(release: AppRelease): InstallStep {
    return this.shown.version === release.version ? this.shown.step : NONE;
  }

  begin(release: AppRelease | null): Promise<void> {
    this.begun ??= this.inOrder(() => this.clearUp(release));
    return this.begun;
  }

  async download(release: AppRelease): Promise<void> {
    const { kind } = this.stepOf(release);
    if (kind !== 'none' && kind !== 'failed') return;
    if (this.shown.step.kind !== 'none' && this.shown.version !== release.version) void this.cancel();
    const turn = this.take(release.version, { kind: 'downloading', done: 0 });
    await this.inOrder(() => this.fetch(release, turn));
  }

  async cancel(): Promise<void> {
    const { kind } = this.shown.step;
    this.take(null, NONE);
    if (kind === 'downloading' || kind === 'checking') await this.native.cancel().catch(() => undefined);
  }

  async discard(): Promise<void> {
    const cancelled = this.cancel();
    await this.inOrder(() => this.deleteFile());
    await cancelled;
  }

  async install(release: AppRelease): Promise<void> {
    const step = this.stepOf(release);
    if (step.kind !== 'ready' && step.kind !== 'permission' && !(step.kind === 'failed' && step.kept)) return;
    if (this.holdsBack()) return;
    if (!this.native.canInstall()) return this.show({ kind: 'permission', refused: false });
    const turn = this.take(release.version, { kind: 'checking' });
    await this.inOrder(() => this.prepare(release, turn));
  }

  async allow(release: AppRelease): Promise<void> {
    if (this.stepOf(release).kind !== 'permission' || this.isWaiting()) return;
    const { turn } = this;
    this.onReturn(() => {
      this.stopWaiting?.();
      void this.remember('');
      if (this.native.canInstall()) void this.install(release);
      else this.show({ kind: 'permission', refused: true });
    });
    await this.remember(JSON.stringify([release.version, this.now()]));
    const opened = await this.native.askToAllow().catch(() => false);
    if (opened || turn !== this.turn) return;
    this.stopWaiting?.();
    this.show({ kind: 'permission', refused: true });
  }

  private async clearUp(release: AppRelease | null): Promise<void> {
    const saved = await this.options.storage.getItem(RESUME_KEY).catch(() => null);
    void this.remember('');
    if (!release || savedFor(saved, this.now()) !== release.version) return this.deleteFile();
    const { turn } = this;
    const { abi, size, sha256 } = release.apk;
    const kept = await this.native.clean(release.version, abi, size, sha256).catch(() => false);
    if (kept && turn === this.turn) this.take(release.version, { kind: 'ready', why: null });
  }

  private async fetch({ version, apk: { abi, size, sha256 } }: AppRelease, turn: number): Promise<void> {
    if (turn !== this.turn) return;
    const listening = this.native.addListener('onProgress', ({ done }) => {
      if (turn === this.turn) this.show(done >= size ? { kind: 'checking' } : { kind: 'downloading', done });
    });
    const said = await this.native.download(version, abi, size, sha256).catch(() => 'failed' as const);
    listening.remove();
    if (turn !== this.turn) {
      if (said === 'done') await this.deleteFile();
      return;
    }
    if (said === 'done') this.show({ kind: 'ready', why: null });
    else if (said === 'cancelled') this.show(NONE);
    else this.show({ kind: 'failed', reason: failureOf(said), kept: false });
  }

  private async prepare({ version, apk: { abi, size, sha256 } }: AppRelease, turn: number): Promise<void> {
    if (turn !== this.turn) return;
    const said = await this.native.prepare(version, abi, size, sha256).catch(() => 'failed' as const);
    if (turn !== this.turn) return;
    if (said !== 'ready') return this.refused(said);
    await this.options.work.flush().catch(() => undefined);
    if (turn !== this.turn || this.holdsBack()) return;
    this.show({ kind: 'opening' });
    void this.confirm(turn);
  }

  private async confirm(turn: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    this.onReturn(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (turn === this.turn && this.shown.step.kind === 'opening') this.show({ kind: 'ready', why: null });
      }, ANSWER_MS);
    });
    const said = await this.native.confirm().catch(() => 'failed' as const);
    clearTimeout(timer);
    if (turn !== this.turn) return;
    this.stopWaiting?.();
    if (said === 'installed') return;
    this.refused(said);
    const { step } = this.shown;
    if (step.kind === 'failed' && !step.kept) await this.inOrder(() => this.deleteFile());
  }

  private refused(said: string): void {
    if (said === 'cancelled') return this.show({ kind: 'ready', why: 'cancelled' });
    if (said === 'permission') return this.show({ kind: 'permission', refused: false });
    const reason = failureOf(said);
    this.show({ kind: 'failed', reason, kept: KEEPS_FILE.has(reason) });
  }

  private holdsBack(): boolean {
    const { work } = this.options;
    const why = work.dictating() ? 'dictating' : work.sending() ? 'sending' : null;
    if (why) this.show({ kind: 'ready', why });
    return why !== null;
  }

  private isWaiting(): boolean {
    return this.stopWaiting !== null;
  }

  private onReturn(back: () => void): void {
    this.stopWaiting?.();
    const stop = (this.options.onForeground ?? appForeground)((active) => {
      if (active) back();
    });
    this.stopWaiting = () => {
      this.stopWaiting = null;
      stop();
    };
  }

  private async deleteFile(): Promise<void> {
    await this.native.clean(null, null, null, null).catch(() => false);
  }

  private async remember(value: string): Promise<void> {
    await this.options.storage.setItem(RESUME_KEY, value).catch(() => undefined);
  }

  private inOrder(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(work).catch(() => undefined);
    return this.queue;
  }

  private take(version: string | null, step: InstallStep): number {
    this.stopWaiting?.();
    this.turn += 1;
    this.set({ version, step });
    return this.turn;
  }

  private show(step: InstallStep): void {
    this.set({ ...this.shown, step });
  }

  private set(view: InstallView): void {
    this.shown = view;
    for (const listener of [...this.listeners]) listener();
  }
}
