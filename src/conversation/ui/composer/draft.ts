import { useEffect, useRef, useState, type RefObject } from 'react';

export interface Selection {
  start: number;
  end: number;
}

export interface DraftState {
  text: string;
  selection: Selection;
}

export interface DraftChange {
  state: DraftState;
  caret: number;
}

export function draftOf(text: string): DraftState {
  return { text, selection: { start: text.length, end: text.length } };
}

export function edited(state: DraftState, text: string): DraftState {
  return { ...state, text };
}

export function selected(state: DraftState, selection: Selection): DraftState {
  return { ...state, selection };
}

export function dictated(state: DraftState, words: string): DraftChange {
  const { before, after } = around(state);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  return put(before, lead + words, trail + after);
}

export function inserted(state: DraftState, words: string): DraftChange {
  const { before, after } = around(state);
  return put(before, words, after);
}

function around({ text, selection }: DraftState): { before: string; after: string } {
  const from = Math.max(0, Math.min(selection.start, selection.end, text.length));
  const to = Math.min(text.length, Math.max(selection.start, selection.end));
  return { before: text.slice(0, from), after: text.slice(to) };
}

function put(before: string, words: string, after: string): DraftChange {
  const caret = before.length + words.length;
  return { state: { text: before + words + after, selection: { start: caret, end: caret } }, caret };
}

/**
 * The composer's draft as one handle, the same object for the composer's life (a dictation started
 * earlier writes into it as it is now).
 */
export interface ComposerDraft {
  readonly text: string;
  edit(next: string | ((now: string) => string)): void;
  insert(words: string): void;
  select(selection: Selection): void;
  dictate(words: string): void;
}

type CaretField = { setSelection?(start: number, end: number): void };

export function useComposerDraft(initialText: string, input: RefObject<object | null>): { text: string; draft: ComposerDraft } {
  const [text, setText] = useState(initialText);
  const caret = useRef<number | null>(null);
  const [draft] = useState<ComposerDraft>(() => {
    let state = draftOf(initialText);
    const write = (next: DraftState) => {
      state = next;
      setText(next.text);
    };
    const change = ({ state: next, caret: at }: DraftChange) => {
      caret.current = at;
      write(next);
    };
    return {
      get text() {
        return state.text;
      },
      edit: (next) => write(edited(state, typeof next === 'function' ? next(state.text) : next)),
      insert: (words) => change(inserted(state, words)),
      select: (selection) => {
        state = selected(state, selection);
      },
      dictate: (words) => change(dictated(state, words)),
    };
  });
  useEffect(() => {
    const at = caret.current;
    if (at === null) return;
    caret.current = null;
    (input.current as CaretField | null)?.setSelection?.(at, at);
  }, [text, input]);
  return { text, draft };
}
