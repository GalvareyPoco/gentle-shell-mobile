import { useEffect, useRef, useState, type RefObject } from 'react';

export interface Selection {
  start: number;
  end: number;
}

export interface Provisional {
  start: number;
  text: string;
}

export interface DraftState {
  text: string;
  selection: Selection;
  provisional: Provisional | null;
}

export interface DraftChange {
  state: DraftState;
  caret: number | null;
}

export function draftOf(text: string): DraftState {
  return { text, selection: { start: text.length, end: text.length }, provisional: null };
}

export function edited(state: DraftState, text: string): DraftState {
  return { ...state, text };
}

export function selected(state: DraftState, selection: Selection): DraftState {
  return { ...state, selection };
}

export function dictateLive(state: DraftState, words: string): DraftChange {
  const out = put(state, words.trim());
  const provisional = out.words ? { start: out.start, text: out.words } : null;
  return moved({ ...state, text: out.text, provisional }, out.start + out.words.length);
}

export function dictateDone(state: DraftState, words: string): DraftChange {
  const trimmed = words.trim();
  if (!trimmed) return dictateDrop(state);
  const out = put(state, trimmed);
  return moved({ ...state, text: out.text, provisional: null }, out.start + out.words.trimEnd().length);
}

export function dictateDrop(state: DraftState): DraftChange {
  const region = holds(state);
  if (!region) return { state: { ...state, provisional: null }, caret: null };
  const text = state.text.slice(0, region.start) + state.text.slice(region.start + region.text.length);
  return moved({ ...state, text, provisional: null }, region.start);
}

export function inserted(state: DraftState, words: string): DraftChange {
  const { text, selection, provisional } = state;
  const from = Math.max(0, Math.min(selection.start, selection.end, text.length));
  const to = Math.min(text.length, Math.max(selection.start, selection.end));
  const next = text.slice(0, from) + words + text.slice(to);
  let region = provisional;
  if (region && to <= region.start) region = { ...region, start: region.start + words.length - (to - from) };
  else if (region && from < region.start + region.text.length) region = null;
  return moved({ ...state, text: next, provisional: region }, from + words.length);
}

/** What dictation wrote stays as it is, no longer its own (the person sends what they see). */
export function keepDictated(state: DraftState): DraftState {
  return { ...state, provisional: null };
}

function moved(state: DraftState, caret: number): DraftChange {
  return { state: { ...state, selection: { start: caret, end: caret } }, caret };
}

function holds({ text, provisional }: DraftState): Provisional | null {
  if (!provisional) return null;
  return text.slice(provisional.start, provisional.start + provisional.text.length) === provisional.text ? provisional : null;
}

function spaced(before: string, after: string, words: string): string {
  if (!words) return words;
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  return `${lead}${words}${trail}`;
}

function put(state: DraftState, words: string) {
  const { text, selection } = state;
  const region = holds(state);
  const from = region ? region.start : Math.max(0, Math.min(selection.start, selection.end, text.length));
  const to = region ? region.start + region.text.length : Math.min(text.length, Math.max(selection.start, selection.end));
  const before = text.slice(0, from);
  const after = text.slice(to);
  const written = spaced(before, after, words);
  return { text: before + written + after, start: from, words: written };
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
  live(words: string): void;
  done(words: string): void;
  drop(): void;
  keep(): void;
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
      if (at !== null) caret.current = at;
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
      live: (words) => change(dictateLive(state, words)),
      done: (words) => change(dictateDone(state, words)),
      drop: () => change(dictateDrop(state)),
      keep: () => {
        state = keepDictated(state);
      },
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
