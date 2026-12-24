import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { ComposerDraft } from '../conversation/ui/composer/draft';
import { getLanguage } from '../i18n/store';
import type { DictationNotice, DictationState } from './dictation';
import { dictationLanguage } from './language';
import { VoiceLevels, type LevelSource } from './levels';
import { appLocalVoice } from './local/app';
import { LocalDictation } from './local/localDictation';
import { appVoiceSettings } from './settings';
import { onDictationToggle } from './shortcut';

export interface DictationControl {
  supported: boolean;
  state: DictationState;
  notice: DictationNotice | null;
  levels: LevelSource;
  toggle(): void;
  cancel(): void;
}

export interface UseDictationOptions {
  shortcut: boolean;
  onNoModel(): void;
}

export function useDictation(draft: ComposerDraft, { shortcut, onNoModel }: UseDictationOptions): DictationControl {
  const [state, setState] = useState<DictationState>('idle');
  const [notice, setNotice] = useState<DictationNotice | null>(null);
  const noModel = useRef(onNoModel);
  useEffect(() => {
    noModel.current = onNoModel;
  });
  const [levels] = useState(() => new VoiceLevels());
  const [dictation] = useState(() => {
    const voice = appLocalVoice();
    if (!voice) return null;
    return new LocalDictation({
      recorder: voice.recorder,
      transcriber: voice.transcriber,
      models: voice.store,
      language: async () => {
        const settings = appVoiceSettings();
        await settings.load();
        return dictationLanguage(settings.get().language, getLanguage());
      },
      sink: {
        state: (next) => {
          if (next === 'starting') levels.reset();
          setState(next);
        },
        notice: setNotice,
        done: (text) => draft.dictate(text),
      },
      onLevel: (level) => levels.push(level),
      onNoModel: () => noModel.current(),
    });
  });
  useEffect(() => {
    if (!dictation) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') dictation.leave();
      else dictation.enter();
    });
    return () => {
      sub?.remove();
      dictation.cancel();
    };
  }, [dictation]);
  useEffect(() => {
    if (!dictation || !shortcut) return;
    return onDictationToggle(() => dictation.toggle());
  }, [dictation, shortcut]);
  return {
    supported: !!dictation,
    state,
    notice,
    levels,
    toggle: () => dictation?.toggle(),
    cancel: () => dictation?.cancel(),
  };
}
