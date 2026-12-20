export type DiffKind = 'gap' | 'add' | 'del' | 'ctx';

export interface DiffRow {
  kind: DiffKind;
  text: string;
}

/** At most this many rows are drawn: a phone's bound, the desktop virtualizes its review. */
export const DIFF_ROWS = 3000;

export function unifiedRows(text: string): DiffRow[] {
  const lines = String(text).split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const first = lines.findIndex((l) => l.startsWith('@@'));
  return (first < 0 ? lines : lines.slice(first)).map((l) =>
    l.startsWith('@@') ? { kind: 'gap', text: l } : { kind: l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : 'ctx', text: l.slice(1) },
  );
}
