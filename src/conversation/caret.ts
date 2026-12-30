export interface Selection {
  start: number;
  end: number;
}

export interface DraftState {
  text: string;
  selection: Selection;
}

interface DraftChange {
  state: DraftState;
  caret: number;
}

export function draftOf(text: string): DraftState {
  return { text, selection: { start: text.length, end: text.length } };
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
