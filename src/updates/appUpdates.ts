import { AppState } from 'react-native';

import { t } from '../i18n';
import type { KeyValueStorage } from '../machines/store';
import type { AppBuild } from './appBuild';
import { fetchAppRelease, keptRelease, type AppRelease } from './appRelease';
import type { AppInstaller } from './installer';
import { field, type StreamFetcher } from './latest';
import { isNewer, stableParts } from './status';

export const APP_UPDATE_KEY = 'gentle-shell-mobile/updates/app/v1';
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export interface AppUpdatesOptions {
  build: AppBuild | null;
  storage: KeyValueStorage;
  fetcher: StreamFetcher;
  installer?: AppInstaller;
  now?: () => number;
  onForeground?: (listener: (active: boolean) => void) => () => void;
}

export interface AppUpdateView {
  automatic: boolean;
  checking: boolean;
  outcome: 'latest' | 'failed' | null;
  release: AppRelease | null;
  offer: AppRelease | null;
  skipping: boolean;
  skipError: string | null;
}

interface Kept {
  automatic: boolean;
  checkedAt: number | null;
  release: AppRelease | null;
  skipped: string | null;
  later: string | null;
}

interface Passing {
  checking: boolean;
  outcome: AppUpdateView['outcome'];
  asked: string | null;
  started: string | null;
  skipError: string | null;
}

const NOTHING_KEPT: Kept = { automatic: true, checkedAt: null, release: null, skipped: null, later: null };

function readKept(raw: string | null, abis: readonly string[]): Kept {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? 'null');
  } catch {
    return NOTHING_KEPT;
  }
  const version = (key: string) => {
    const said = field(value, key);
    return typeof said === 'string' && stableParts(said) ? said : null;
  };
  const checkedAt = field(value, 'checkedAt');
  return {
    automatic: field(value, 'automatic') !== false,
    checkedAt: typeof checkedAt === 'number' && Number.isFinite(checkedAt) ? checkedAt : null,
    release: keptRelease(field(value, 'release'), abis),
    skipped: version('skipped'),
    later: version('later'),
  };
}

function isDue(checkedAt: number | null, now: number): boolean {
  return checkedAt === null || now < checkedAt || now - checkedAt >= CHECK_EVERY_MS;
}

function appForeground(listener: (active: boolean) => void): () => void {
  const watch = AppState.addEventListener('change', (state) => listener(state === 'active'));
  return () => watch.remove();
}

export class AppUpdates {
  readonly build: AppBuild | null;
  readonly installer: AppInstaller | null;
  private kept = NOTHING_KEPT;
  private passing: Passing = { checking: false, outcome: null, asked: null, started: null, skipError: null };
  private shown: AppUpdateView;
  private reading: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private tapped = false;
  private unlisten: (() => void) | null = null;
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly options: AppUpdatesOptions) {
    this.build = options.build;
    this.installer = options.installer ?? null;
    this.now = options.now ?? Date.now;
    this.shown = this.seen();
  }

  view = (): AppUpdateView => this.shown;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  async start(): Promise<void> {
    if (!this.build?.release || this.unlisten) return;
    this.unlisten = (this.options.onForeground ?? appForeground)((active) => {
      if (active) void this.checkWhenDue();
    });
    await this.read().catch(() => undefined);
    void this.installer?.begin(this.shown.release);
    await this.checkWhenDue();
  }

  stop(): void {
    this.unlisten?.();
    this.unlisten = null;
  }

  async check(): Promise<void> {
    if (!this.build?.release) return;
    await this.read().catch(() => undefined);
    this.tapped = true;
    this.set({}, { outcome: null });
    await this.run(this.build);
  }

  async setAutomatic(automatic: boolean): Promise<void> {
    await this.read().catch(() => undefined);
    this.set({ automatic });
    await this.save().catch(() => undefined);
  }

  async skip(version: string): Promise<void> {
    const { skipped } = this.kept;
    const { asked } = this.passing;
    this.set({ skipped: version }, { asked: null, skipError: null });
    try {
      await this.save();
      void this.installer?.discard();
    } catch (error) {
      this.set({ skipped }, { asked, skipError: `${t('settings.updates.skip_error')} ${error instanceof Error ? error.message : String(error)}` });
    }
  }

  async download(release: AppRelease): Promise<void> {
    void this.installer?.download(release);
    this.set({ later: null }, { started: release.version });
    await this.save().catch(() => undefined);
  }

  async later(version: string): Promise<void> {
    this.set({ later: version }, { started: null });
    await this.save().catch(() => undefined);
  }

  private async checkWhenDue(): Promise<void> {
    try {
      await this.read();
    } catch {
      return;
    }
    if (!this.build || !this.unlisten || !this.kept.automatic || !isDue(this.kept.checkedAt, this.now())) return;
    await this.run(this.build);
  }

  private run(build: AppBuild): Promise<void> {
    this.running ??= this.ask(build).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async ask({ version, abis }: AppBuild): Promise<void> {
    const { later } = this.kept;
    this.set({}, { checking: true });
    const found = await fetchAppRelease(this.options.fetcher, abis);
    const { tapped } = this;
    this.tapped = false;
    if (!found) return this.set({}, { checking: false, ...(tapped && { outcome: 'failed' }) });
    const release = isNewer(found.version, version) ? found : null;
    const newest = release?.version ?? null;
    const putOff = this.kept.later === later ? null : this.kept.later;
    this.set(
      { checkedAt: this.now(), release, later: tapped && newest !== this.passing.started ? newest : putOff },
      { checking: false, ...(tapped && { outcome: release ? null : 'latest', asked: newest }) },
    );
    void this.installer?.keepOnly(newest);
    await this.save().catch(() => undefined);
  }

  private read(): Promise<void> {
    this.reading ??= this.options.storage.getItem(APP_UPDATE_KEY).then(
      (raw) => {
        this.set(readKept(raw, this.build?.abis ?? []));
      },
      (error: unknown) => {
        this.reading = null;
        throw error;
      },
    );
    return this.reading;
  }

  private async save(): Promise<void> {
    await this.options.storage.setItem(APP_UPDATE_KEY, JSON.stringify(this.kept));
  }

  private seen(): AppUpdateView {
    const { automatic, release: found, skipped, later } = this.kept;
    const { checking, outcome, asked, started, skipError } = this.passing;
    const release = this.build?.release && found && isNewer(found.version, this.build.version) ? found : null;
    const skips = !!release && release.version === skipped;
    const offered = (automatic || release?.version === started) && !skips && release?.version !== later;
    return { automatic, checking, outcome, release, offer: offered ? release : null, skipping: skips && asked !== skipped, skipError };
  }

  private set(kept: Partial<Kept>, passing: Partial<Passing> = {}): void {
    this.kept = { ...this.kept, ...kept };
    this.passing = { ...this.passing, ...passing };
    this.shown = this.seen();
    for (const listener of [...this.listeners]) listener();
  }
}
