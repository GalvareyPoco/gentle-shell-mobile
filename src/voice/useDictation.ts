import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { DictationNotice, DictationState } from './dictation';
import type { DictationField, DictationHome, DictationView } from './dictations';
import { VoiceLevels, type LevelSource } from './levels';
import { appLocalVoice } from './local/app';
import { onDictationToggle } from './shortcut';

export interface DictationControl {
  supported: boolean;
  state: DictationState;
  notice: DictationNotice | null;
  levels: LevelSource;
  toggle(): void;
  cancel(): void;
}

export interface UseDictationOptions extends DictationField {
  home?: DictationHome;
  shown: boolean;
  inSight: boolean;
  shortcut: boolean;
}

const NONE: DictationView = { state: 'idle', notice: null };
const NO_LEVELS = new VoiceLevels();
const nothing = () => undefined;
const never = () => nothing;
const none = () => NONE;

export function useDictation({ home, shown, inSight, shortcut, write, onNoModel }: UseDictationOptions): DictationControl {
  const latest = useRef({ home, write, onNoModel });
  useLayoutEffect(() => {
    latest.current = { home, write, onNoModel };
  });
  const dictationOf = (key: string | undefined) => ({ key, dictation: appLocalVoice()?.dictations.of(key) ?? null });
  const [held, setHeld] = useState(() => dictationOf(home?.key));
  if (held.key !== home?.key) setHeld(dictationOf(home?.key));
  const { dictation } = held;
  const { state, notice } = useSyncExternalStore(dictation?.subscribe ?? never, dictation?.snapshot ?? none);
  useLayoutEffect(() => {
    const { home: kept } = latest.current;
    return dictation?.attach(
      { write: (words) => latest.current.write(words), onNoModel: () => latest.current.onNoModel() },
      kept ?? null,
    );
  }, [dictation]);
  useLayoutEffect(() => {
    if (!shown) dictation?.hide();
  }, [dictation, shown]);
  useLayoutEffect(() => dictation?.look(inSight), [dictation, inSight]);
  useEffect(() => {
    if (!dictation || !shortcut) return;
    return onDictationToggle(dictation.toggle);
  }, [dictation, shortcut]);
  return {
    supported: !!dictation,
    state,
    notice,
    levels: dictation?.levels ?? NO_LEVELS,
    toggle: dictation?.toggle ?? nothing,
    cancel: dictation?.cancel ?? nothing,
  };
}
