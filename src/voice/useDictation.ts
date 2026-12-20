import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import type { ComposerDraft } from '../conversation/ui/composer/draft';
import { getLanguage } from '../i18n/store';
import { Dictation, type DictationNotice, type DictationState, type NoticeDetail } from './dictation';
import { dictationLanguage } from './language';
import { loadRecognizer } from './native';
import { appVoiceSettings } from './settings';
import { onDictationToggle } from './shortcut';
import { recognizerSupport } from './support';

export interface DictationControl {
  supported: boolean;
  state: DictationState;
  notice: DictationNotice | null;
  detail: NoticeDetail | null;
  toggle(): void;
  cancel(): void;
  release(): void;
  download(): void;
  allowNetwork(): void;
}

export interface UseDictationOptions {
  shortcut?: boolean;
}

export function useDictation(draft: ComposerDraft, options: UseDictationOptions = {}): DictationControl {
  const [state, setState] = useState<DictationState>('idle');
  const [{ notice, detail }, setNotice] = useState<{ notice: DictationNotice | null; detail: NoticeDetail | null }>({ notice: null, detail: null });
  const [dictation] = useState(() => {
    const module = loadRecognizer();
    const support = recognizerSupport(module);
    const ios = Platform.OS === 'ios';
    const made =
      module && support.available
        ? new Dictation({
            module,
            // iOS answers supportsOnDeviceRecognition() for the device's default locale, not the
            // dictation language: there the start for each locale decides.
            onDevice: ios || support.onDevice,
            ios,
            networkAllowed: async () => {
              const settings = appVoiceSettings();
              await settings.load();
              return settings.get().networkFallback;
            },
            language: () => dictationLanguage(appVoiceSettings().get().language, getLanguage()),
            sink: {
              state: setState,
              notice: (next, info) => setNotice({ notice: next, detail: next ? (info ?? null) : null }),
              live: (text) => draft.live(text),
              done: (text) => draft.done(text),
              drop: () => draft.drop(),
            },
          })
        : null;
    return made;
  });
  useEffect(() => () => dictation?.release(), [dictation]);
  // The microphone never stays on behind the app: going to the background stops it too.
  useEffect(() => {
    if (!dictation) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') dictation.release();
    });
    return () => sub?.remove();
  }, [dictation]);
  const shortcut = !!options.shortcut;
  useEffect(() => {
    if (!dictation || !shortcut) return;
    return onDictationToggle(() => dictation.toggle());
  }, [dictation, shortcut]);
  return {
    supported: !!dictation,
    state,
    notice,
    detail,
    toggle: () => dictation?.toggle(),
    cancel: () => dictation?.cancel(),
    release: () => dictation?.release(),
    download: () => void dictation?.download(),
    allowNetwork: () => {
      void appVoiceSettings().setNetworkFallback(true);
      dictation?.clearNotice();
    },
  };
}
