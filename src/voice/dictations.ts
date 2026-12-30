import { AppState } from 'react-native';

import { getLanguage } from '../i18n/store';
import type { DictationNotice, DictationState } from './dictation';
import { dictationLanguage } from './language';
import { VoiceLevels } from './levels';
import { LocalDictation, type LocalDictationOptions, type Microphone } from './local/localDictation';
import { appVoiceSettings } from './settings';

export interface DictationHome {
  key: string;
  dictate(words: string): void;
}

export interface DictationField {
  write(words: string): void;
  onNoModel(): void;
}

export interface DictationView {
  state: DictationState;
  notice: DictationNotice | null;
}

type Parts = Pick<LocalDictationOptions, 'recorder' | 'transcriber' | 'models'>;

const QUIET: DictationView = { state: 'idle', notice: null };

async function language(): Promise<string> {
  const settings = appVoiceSettings();
  await settings.load();
  return dictationLanguage(settings.get().language, getLanguage());
}

export class SessionDictation {
  readonly levels = new VoiceLevels();
  private view = QUIET;
  private home: DictationHome | null = null;
  private field: DictationField | null = null;
  private inSight = false;
  private seen = false;
  private app: { remove(): void } | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly local: LocalDictation;

  constructor(
    parts: Parts,
    microphone: Microphone,
    private readonly inUse: (used: boolean) => void,
  ) {
    this.local = new LocalDictation(
      {
        ...parts,
        language,
        sink: {
          state: (state) => {
            if (state === 'starting') this.levels.reset();
            this.set({ state });
          },
          notice: (notice) => this.set({ notice }),
          done: (words) => (this.field ? this.field.write(words) : this.home?.dictate(words)),
        },
        onLevel: (level) => this.levels.push(level),
        onNoModel: () => this.field?.onNoModel(),
      },
      microphone,
    );
  }

  snapshot = (): DictationView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  toggle = (): void => this.local.toggle();

  cancel = (): void => this.local.cancel();

  attach(field: DictationField, home: DictationHome | null): () => void {
    this.field = field;
    this.home = home;
    this.inUse(true);
    this.app ??= AppState.addEventListener('change', (next) => {
      if (next === 'background') this.local.leave();
      else this.local.enter();
    });
    return () => {
      if (this.field === field) this.detach();
    };
  }

  hide(): void {
    this.local.settle();
  }

  look(inSight: boolean): void {
    this.inSight = inSight;
    if (inSight && this.view.notice) this.seen = true;
  }

  private detach(): void {
    this.field = null;
    if (this.home) this.local.settle();
    else this.local.cancel();
    this.inSight = false;
    this.set(this.seen ? { notice: null } : {});
  }

  private set(change: Partial<DictationView>): void {
    this.view = { ...this.view, ...change };
    if ('notice' in change) this.seen = this.inSight && !!change.notice;
    for (const listener of [...this.listeners]) listener();
    if (this.field || this.view.state !== 'idle' || this.view.notice) return;
    this.app?.remove();
    this.app = null;
    this.inUse(false);
  }
}

export class Dictations {
  private readonly bySession = new Map<string, SessionDictation>();
  private readonly microphone: Microphone = { free: Promise.resolve() };
  private readonly active = new Set<SessionDictation>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly parts: Parts) {}

  inUse = (): boolean => this.active.size > 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  of(key: string | undefined): SessionDictation {
    const known = key === undefined ? undefined : this.bySession.get(key);
    if (known) return known;
    const made: SessionDictation = new SessionDictation(this.parts, this.microphone, (used) => {
      if (key === undefined) return;
      if (used) this.bySession.set(key, made);
      else if (this.bySession.get(key) === made) this.bySession.delete(key);
    });
    made.subscribe(() => this.follow(made));
    return made;
  }

  private follow(dictation: SessionDictation): void {
    const was = this.inUse();
    if (dictation.snapshot().state === 'idle') this.active.delete(dictation);
    else this.active.add(dictation);
    if (this.inUse() !== was) for (const listener of [...this.listeners]) listener();
  }
}
