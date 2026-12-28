import { useEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';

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

class Written implements ComposerDraft {
  private selection: Selection | null = null;
  private moved: number | null = null;

  constructor(private readonly work: ChatWork<PickedImage>) {}

  insert = (words: string): void => {
    const text = this.work.draft?.text ?? '';
    const change = inserted({ text, selection: this.selection ?? at(text.length) }, words);
    this.moveTo(change.caret);
    this.work.write(change.state.text);
  };

  select = (selection: Selection): void => {
    this.selection = selection;
  };

  dictate = (words: string): void => this.moveTo(this.work.dictate(words, this.selection ?? undefined));

  takeCaret(): number | null {
    const { moved } = this;
    this.moved = null;
    return moved;
  }

  private moveTo(caret: number): void {
    this.selection = at(caret);
    this.moved = caret;
  }
}

export function useComposerDraft(work: ChatWork<PickedImage>, input: RefObject<object | null>): { text: string; draft: ComposerDraft } {
  const text = useSyncExternalStore(work.subscribe, () => work.draft?.text ?? '');
  const draft = useMemo(() => new Written(work), [work]);
  useEffect(() => {
    const caret = draft.takeCaret();
    if (caret !== null) (input.current as CaretField | null)?.setSelection?.(caret, caret);
  }, [text, input, draft]);
  return { text, draft };
}
