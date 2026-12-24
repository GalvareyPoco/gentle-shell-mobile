import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import type { ComposerDraft } from '../conversation/ui/composer/draft';
import { getLanguage } from '../i18n/store';
import { Dictation, type DictationNotice, type DictationSink, type DictationState, type NoticeDetail } from './dictation';
import { SwitchingDictation } from './dictationSwitch';
import { dictationLanguage } from './language';
import { VoiceLevels, type LevelSource } from './levels';
import { appLocalVoice } from './local/app';
import { LocalDictation } from './local/localDictation';
import { usesLocalModel } from './models/store';
import { loadRecognizer } from './native';
import { askPermission } from './permission';
import { appVoiceSettings } from './settings';
import { onDictationToggle } from './shortcut';
import { recognizerSupport } from './support';

export interface DictationControl {
  supported: boolean;
  state: DictationState;
  notice: DictationNotice | null;
  detail: NoticeDetail | null;
  levels: LevelSource;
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
  const [{ dictation, system, voice, levels }] = useState(() => {
    const levels = new VoiceLevels();
    const module = loadRecognizer();
    const support = recognizerSupport(module);
    const ios = Platform.OS === 'ios';
    const language = () => dictationLanguage(appVoiceSettings().get().language, getLanguage());
    const sink: DictationSink = {
      state: (next) => {
        if (next === 'starting') levels.reset();
        setState(next);
      },
      notice: (next, info) => setNotice({ notice: next, detail: next ? (info ?? null) : null }),
      live: (text) => draft.live(text),
      done: (text) => draft.done(text),
      drop: () => draft.drop(),
    };
    const system =
      module && support.available
        ? new Dictation({
            module,
            onDevice: ios || support.onDevice,
            ios,
            networkAllowed: async () => {
              const settings = appVoiceSettings();
              await settings.load();
              return settings.get().networkFallback;
            },
            language,
            sink,
          })
        : null;
    const voice = appLocalVoice();
    if (!voice) return { dictation: system, system, voice, levels };
    const local = new LocalDictation({
      recorder: voice.recorder,
      transcriber: voice.transcriber,
      permission: async () => {
        await appVoiceSettings().load();
        return module ? askPermission(() => module.getMicrophonePermissionsAsync?.(), () => module.requestMicrophonePermissionsAsync()) : true;
      },
      models: voice.store,
      language,
      sink,
      onLevel: (level) => levels.push(level),
    });
    return { dictation: new SwitchingDictation({ system, local, models: voice.store, sink }), system, voice, levels };
  });
  const subscribe = useCallback((listener: () => void) => voice?.store.subscribe(listener) ?? (() => undefined), [voice]);
  const localChosen = () => !!voice && usesLocalModel(voice.store.get());
  const supported = useSyncExternalStore(subscribe, localChosen, localChosen) || !!system;
  useEffect(() => {
    void voice?.store.load();
  }, [voice]);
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
    if (!dictation || !supported || !shortcut) return;
    return onDictationToggle(() => dictation.toggle());
  }, [dictation, supported, shortcut]);
  return {
    supported,
    state,
    notice,
    detail,
    levels,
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
