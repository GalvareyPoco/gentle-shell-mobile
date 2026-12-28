type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);
const optStr = (value: unknown): string | null | undefined => (typeof value === 'string' ? value : value == null ? null : undefined);

export const PAGE_SIZE = 50;
const CHUNK_TEXT = 64 * 1024;

export interface Bounds {
  generation: string;
  total: number;
  start: number;
  before: string | null;
  after: string | null;
}

export interface Fragment {
  reference: string;
  bytes: number;
  limit: number;
  last: number | null;
  images: Rec[];
  previous: number | null;
  next: number | null;
}

export interface Page {
  bounds: Bounds;
  messages: Rec[];
  fragment: Fragment | null;
}

export function parsePage(data: unknown): Page | null {
  const d = rec(data);
  const b = rec(d.historyPage);
  const generation = typeof b.generation === 'string' ? b.generation : '';
  const total = num(b.total);
  const start = num(b.start);
  const before = optStr(b.before);
  const after = optStr(b.after);
  if (!Array.isArray(d.messages) || total == null || start == null || before === undefined || after === undefined) return null;
  const messages = d.messages.map(rec);
  const end = start + messages.length;
  if (messages.length < 1 || messages.length > PAGE_SIZE || end > total || !generation || (before != null) !== start > 0 || (after != null) !== end < total) return null;
  let fragment: Fragment | null = null;
  const only = messages.length === 1 ? messages[0] : null;
  const bytes = num(only?.historyBytes);
  if (only && bytes != null && typeof only.historyRef === 'string') {
    const last = num(only.historyLast);
    const tail = num(only.historyImageTail) ?? 0;
    const limit = bytes + tail;
    if ((last != null && last >= limit) || (tail > 0 && last !== limit - 1)) return null;
    const images = (Array.isArray(only.historyImages) ? only.historyImages : []).map(rec).filter((block) => block.type === 'image');
    fragment = { reference: only.historyRef, bytes, limit, last, images, previous: null, next: null };
  }
  return { bounds: { generation, total, start, before, after }, messages, fragment };
}

export interface Earlier {
  file: string;
  start: string;
  before: string | null;
  messages: Rec[];
}

const firstSaid = (messages: readonly unknown[]): Rec => rec(messages.find((message) => rec(message).role !== 'system'));

export function compactionAt(messages: readonly unknown[]): string | null {
  const first = firstSaid(messages);
  return first.role === 'compactionSummary' ? `compaction-${String(first.timestamp ?? '')}` : null;
}

export function wholePage(snapshot: unknown): Page | null {
  const d = rec(snapshot);
  if (d.historyPage != null || !Array.isArray(d.messages)) return null;
  if (compactionAt(d.messages) === null && typeof d.historyBefore !== 'string') return null;
  const messages = d.messages.map(rec);
  return { bounds: { generation: '', total: messages.length, start: 0, before: null, after: null }, messages, fragment: null };
}

export function earlierOf(snapshot: unknown): Earlier | null {
  const d = rec(snapshot);
  if (typeof d.historyBefore !== 'string') return null;
  const file = rec(d.state).sessionFile;
  return { file: typeof file === 'string' ? file : '', start: d.historyBefore, before: d.historyBefore, messages: [] };
}

export function withPageBefore(earlier: Earlier, data: unknown): Earlier | null {
  const d = rec(data);
  const before = optStr(d.historyBefore);
  if (!Array.isArray(d.messages) || before === undefined || d.messages.length > PAGE_SIZE) return null;
  if (before !== null && (before === earlier.before || !d.messages.length)) return null;
  return { ...earlier, before, messages: [...d.messages.map(rec), ...earlier.messages] };
}

const pageEnd = (page: Page) => page.bounds.start + page.messages.length;

export function adjacentBefore(page: Page, older: Page): boolean {
  return page.bounds.generation === older.bounds.generation && page.bounds.total === older.bounds.total && pageEnd(older) === page.bounds.start;
}

export type Fetch = { kind: 'page'; cursor: string } | { kind: 'chunk'; page: Page; offset: number } | { kind: 'earlier'; before: string };

export function fetchCommand(fetch: Fetch): Rec {
  if (fetch.kind === 'earlier') return { type: 'get_earlier_history', before: fetch.before };
  return fetch.kind === 'page' ? { type: 'get_history_page', cursor: fetch.cursor } : { type: 'get_history_chunk', ref: fetch.page.fragment?.reference, offset: fetch.offset };
}

export function initialChunk(page: Page): Fetch | null {
  return page.fragment ? { kind: 'chunk', page, offset: page.fragment.last ?? 0 } : null;
}

export function olderFetch(page: Page): Fetch | null {
  return page.bounds.before != null ? { kind: 'page', cursor: page.bounds.before } : null;
}

export function fillChunk(page: Page, data: unknown, offset: number): Page | null {
  const d = rec(data);
  const fragment = page.fragment;
  if (!fragment || typeof d.text !== 'string') return null;
  const text = d.text;
  const previous = num(d.previous);
  const next = num(d.next);
  const images = Array.isArray(d.historyImages) ? d.historyImages.map(rec) : [];
  if (images.length > 64 || images.some((b) => b.type !== 'image' || typeof b.ref !== 'string')) return null;
  const length = new TextEncoder().encode(text).length;
  let end: number;
  if (offset >= fragment.bytes) {
    if (text !== '' || images.length === 0) return null;
    end = offset + 1;
  } else {
    end = offset + length;
    if (text === '' || length > CHUNK_TEXT || end > fragment.bytes) return null;
  }
  if (
    end > fragment.limit ||
    next !== (end < fragment.limit ? end : null) ||
    (fragment.last != null && (offset > fragment.last || (offset === fragment.last) !== (next == null))) ||
    num(d.start) !== offset ||
    (previous != null) !== offset > 0 ||
    (previous != null && previous >= offset)
  ) {
    return null;
  }
  const content: Rec[] = [{ type: 'text', text }, ...(offset === 0 ? fragment.images : []), ...images];
  const message = { ...page.messages[0] };
  if (message.role === 'bashExecution') message.output = text;
  else message.content = content;
  return { ...page, messages: [message], fragment: { ...fragment, previous, next } };
}
