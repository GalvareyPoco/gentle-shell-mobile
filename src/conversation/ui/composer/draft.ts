import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

import { inserted, type Selection } from '../../caret';
import type { ChatWork } from '../../chatWork';
import type { PickedImage } from '../images';

export interface ComposerDraft {
  insert(words: string): void;
  select(selection: Selection): void;
  dictate(words: string): void;
}

type CaretField = { setSelection?(start: number, end: number): void };

const at = (caret: number): Selection => ({ start: caret, end: caret });

export function useComposerDraft(work: ChatWork<PickedImage>, input: RefObject<object | null>): { text: string; draft: ComposerDraft } {
  const text = useSyncExternalStore(work.subscribe, () => work.draft?.text ?? '');
  const caret = useRef<number | null>(null);
  const [draft] = useState<ComposerDraft>(() => {
    let selection: Selection | null = null;
    const moveTo = (next: number) => {
      selection = at(next);
      caret.current = next;
    };
    const now = () => work.draft?.text ?? '';
    return {
      insert: (words) => {
        const change = inserted({ text: now(), selection: selection ?? at(now().length) }, words);
        moveTo(change.caret);
        work.write(change.state.text);
      },
      select: (next) => {
        selection = next;
      },
      dictate: (words) => moveTo(work.dictate(words, selection ?? undefined)),
    };
  });
  useEffect(() => {
    const next = caret.current;
    if (next === null) return;
    caret.current = null;
    (input.current as CaretField | null)?.setSelection?.(next, next);
  }, [text, input]);
  return { text, draft };
}
