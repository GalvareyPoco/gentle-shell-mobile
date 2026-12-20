import { makeEvent, type Change, type GenUiEvent } from '../events';
import type { Decision, ReviewFile, ReviewHunk, ReviewSpec, SurfaceOf } from '../types';
import { arr, clip, cloneJson, isObject, str } from '../util';

type Review = Pick<SurfaceOf<'review'>, 'id' | 'version' | 'kind' | 'spec'>;

export const MAX_COMMENT = 1000;

export type LineKind = 'add' | 'del' | 'ctx';
export interface DiffLine {
  kind: LineKind;
  text: string;
}

function lineKind(kind: unknown): LineKind {
  switch (str(kind).trim().toLowerCase()) {
    case 'add':
    case 'added':
    case '+':
    case 'insert':
    case 'ins':
      return 'add';
    case 'del':
    case 'delete':
    case 'deleted':
    case 'remove':
    case 'removed':
    case '-':
      return 'del';
    default:
      return 'ctx';
  }
}

export function hunkLine(line: unknown): DiffLine {
  if (isObject(line)) return { kind: lineKind(line.kind ?? line.type), text: str(line.text) };
  const t = str(line);
  return { kind: t[0] === '+' ? 'add' : t[0] === '-' ? 'del' : 'ctx', text: t.slice(1) };
}

export function lineDiff(before: unknown, after: unknown): DiffLine[] {
  const a = String(before ?? '').split('\n');
  const b = String(after ?? '').split('\n');
  if (a.length * b.length > 250000) {
    return [...a.map((t): DiffLine => ({ kind: 'del', text: t })), ...b.map((t): DiffLine => ({ kind: 'add', text: t }))];
  }
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: 'ctx', text: a[i] });
      i++;
      j++;
    } else if (j < b.length && (i >= a.length || dp[i][j + 1] >= dp[i + 1][j])) {
      out.push({ kind: 'add', text: b[j++] });
    } else {
      out.push({ kind: 'del', text: a[i++] });
    }
  }
  return out;
}

export const textDiff = (file: ReviewFile): DiffLine[] =>
  lineDiff(file.before, file.after).filter(
    (l, i, all) => l.kind !== 'ctx' || all.slice(Math.max(0, i - 2), i + 3).some((x) => x.kind !== 'ctx'),
  );

export const filesOf = (spec: ReviewSpec): ReviewFile[] => arr<ReviewFile>(spec.files).filter((f) => isObject(f));
export const hunksOf = (file: ReviewFile): ReviewHunk[] => arr<ReviewHunk>(file.hunks).filter((h) => isObject(h));

export const hunkName = (file: ReviewFile, at: number): string =>
  hunksOf(file).length === 1 ? str(file.path) : `hunk ${at + 1} of ${str(file.path)}`;

export const identified = (hunk: ReviewHunk): hunk is ReviewHunk & { id: string } => typeof hunk.id === 'string' && hunk.id !== '';

export interface HunkAt {
  id: string;
  file: ReviewFile;
  fileIndex: number;
  hunkIndex: number;
  at: number;
  hunk: ReviewHunk;
}

/**
 * Every hunk with its id: the agent's, else `h<n>` from the hunk's place in the whole review
 * (1-based), moving on while that id is given to another hunk or already taken.
 */
export function hunksAt(spec: ReviewSpec): HunkAt[] {
  const files = arr<ReviewFile>(spec.files);
  const given = new Set(files.flatMap((f) => (isObject(f) ? arr<ReviewHunk>(f.hunks) : [])).filter((h) => isObject(h) && identified(h)).map((h) => h.id as string));
  const seen = new Set<string>();
  const out: HunkAt[] = [];
  let counter = 0;
  files.forEach((file, fileIndex) => {
    if (!isObject(file)) return;
    let at = 0;
    arr<ReviewHunk>(file.hunks).forEach((hunk, hunkIndex) => {
      if (!isObject(hunk)) return;
      counter += 1;
      let id = identified(hunk) ? hunk.id : '';
      for (let n = counter; !id; n++) if (!given.has(`h${n}`) && !seen.has(`h${n}`)) id = `h${n}`;
      if (seen.has(id)) return;
      seen.add(id);
      out.push({ id, file, fileIndex, hunkIndex, at: at++, hunk });
    });
  });
  return out;
}

export interface HunkPick {
  decision: Decision | null;
  comment: string | null;
}
export type ReviewWork = Record<string, HunkPick>;

const decisionOf = (h: ReviewHunk): Decision | null => (h.decision === 'accepted' || h.decision === 'rejected' ? h.decision : null);

export function cleanComment(text: string | null | undefined): string | null {
  const t = (text ?? '').trim();
  return t ? clip(t, MAX_COMMENT) : null;
}

export function workOf(spec: ReviewSpec): ReviewWork {
  const out: ReviewWork = {};
  for (const h of hunksAt(spec)) out[h.id] = { decision: decisionOf(h.hunk), comment: cleanComment(str(h.hunk.comment ?? '')) };
  return out;
}

export function decide(spec: ReviewSpec, work: ReviewWork, id: string, decision: Decision): ReviewWork {
  const h = hunksAt(spec).find((x) => x.id === id);
  if (!h || h.hunk.applied) return work;
  const now = work[id] ?? { decision: null, comment: null };
  return { ...work, [id]: { ...now, decision: now.decision === decision ? null : decision } };
}

export function decideAll(spec: ReviewSpec, work: ReviewWork, path: string | null, decision: Decision): ReviewWork {
  const next = { ...work };
  for (const h of hunksAt(spec)) {
    if (h.hunk.applied || (path !== null && str(h.file.path) !== path)) continue;
    next[h.id] = { ...(next[h.id] ?? { comment: null }), decision };
  }
  return next;
}

export function setComment(spec: ReviewSpec, work: ReviewWork, id: string, text: string): ReviewWork {
  const h = hunksAt(spec).find((x) => x.id === id);
  if (!h || h.hunk.applied) return work;
  const now = work[id] ?? { decision: null, comment: null };
  return { ...work, [id]: { ...now, comment: cleanComment(text) } };
}

export function progress(spec: ReviewSpec, work: ReviewWork, path?: string): { decided: number; total: number } {
  const hunks = hunksAt(spec).filter((h) => path === undefined || str(h.file.path) === path);
  return { decided: hunks.filter((h) => (work[h.id]?.decision ?? null) !== null).length, total: hunks.length };
}

const quote = (text: string) => `“${clip(text, 80)}”`;

function describe(name: string, before: HunkPick, after: HunkPick): string {
  const parts: string[] = [];
  if (before.decision !== after.decision) {
    parts.push(after.decision === 'accepted' ? `accepted ${name}` : after.decision === 'rejected' ? `rejected ${name}` : `left ${name} undecided`);
  }
  if (before.comment !== after.comment) {
    if (after.comment === null) parts.push(`removed the comment on ${name}`);
    else parts.push(parts.length ? `commenting ${quote(after.comment)}` : `commented on ${name}: ${quote(after.comment)}`);
  }
  return parts.join(', ');
}

export function reviewEvent(surface: Review, work: ReviewWork): GenUiEvent {
  const base = workOf(surface.spec);
  const changes: Change[] = [];
  const summary: string[] = [];
  const next = cloneJson(surface.spec);
  for (const h of hunksAt(surface.spec)) {
    const copy = next.files?.[h.fileIndex]?.hunks?.[h.hunkIndex];
    if (copy && !identified(copy)) copy.id = h.id;
    const before = base[h.id];
    const after = work[h.id];
    if (!before || !after || h.hunk.applied) continue;
    if (before.decision === after.decision && before.comment === after.comment) continue;
    const change: Change = { op: 'decide', hunk: h.id, decision: after.decision };
    if (after.comment !== null) change.comment = after.comment;
    changes.push(change);
    summary.push(describe(hunkName(h.file, h.at), before, after));
    if (copy) {
      if (after.decision) copy.decision = after.decision;
      else delete copy.decision;
      if (after.comment !== null) copy.comment = after.comment;
      else delete copy.comment;
    }
  }
  return makeEvent(surface, changes, summary, next);
}

export type Decisions = Record<string, Decision>;

export function decisionsOf(spec: ReviewSpec): Decisions {
  const out: Decisions = {};
  for (const [id, pick] of Object.entries(workOf(spec))) if (pick.decision) out[id] = pick.decision;
  return out;
}

export function decisionsEvent(surface: Review, decisions: Decisions): GenUiEvent {
  const work = workOf(surface.spec);
  for (const [id, decision] of Object.entries(decisions)) if (work[id]) work[id] = { ...work[id], decision };
  return reviewEvent(surface, work);
}

