import { useEffect, useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';

export const VOICE_SETTINGS_KEY = 'gentle-shell-mobile/voice/v1';

export interface VoicePrefs {
  language: string;
}

const DEFAULTS: VoicePrefs = { language: 'app' };

function readLanguage(value: unknown): string {
  return typeof value === 'string' && /^[a-z]{2,3}$/i.test(value) ? value.toLowerCase() : 'app';
}

export class VoiceSettings {
  private prefs: VoicePrefs = DEFAULTS;
  private loading: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {}

  readonly get = (): VoicePrefs => this.prefs;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  load(): Promise<void> {
    this.loading ??= (async () => {
      try {
        const raw = await this.storage.getItem(VOICE_SETTINGS_KEY);
        const parsed = raw ? (JSON.parse(raw) as Partial<Record<keyof VoicePrefs, unknown>>) : null;
        if (parsed && typeof parsed === 'object') {
          this.apply({ language: readLanguage(parsed.language) });
        }
      } catch {
      }
    })();
    return this.loading;
  }

  async setLanguage(language: string): Promise<void> {
    await this.load();
    const next = { language: readLanguage(language) };
    await this.storage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(next));
    this.apply(next);
  }

  private apply(next: VoicePrefs) {
    if (next.language === this.prefs.language) return;
    this.prefs = next;
    for (const l of [...this.listeners]) l();
  }
}

let app: VoiceSettings | null = null;

export function appVoiceSettings(): VoiceSettings {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = new VoiceSettings(storage);
  return app;
}

export function setAppVoiceSettings(settings: VoiceSettings | null): void {
  app = settings;
}

export function useVoicePrefs(settings: VoiceSettings = appVoiceSettings()): VoicePrefs {
  useEffect(() => {
    void settings.load();
  }, [settings]);
  return useSyncExternalStore(settings.subscribe, settings.get, settings.get);
}
