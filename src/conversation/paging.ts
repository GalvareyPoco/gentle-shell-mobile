import type { RelayMessage } from '../relay/protocol';
import { adjacentBefore, compactionAt, earlierOf, fetchCommand, fillChunk, initialChunk, olderFetch, parsePage, wholePage, withPageBefore, type Earlier, type Fetch, type Page } from './history';
import { windowOf, type ToolOrigin } from './transcript';
import type { Item, ToolItem, TranscriptState } from './types';

export interface HistoryView {
  older: boolean;
  status: 'loading' | 'retry' | null;
}

export const NO_HISTORY: HistoryView = { older: false, status: null };

export interface PagedChat {
  view(): { readonly status: string; readonly transcript: TranscriptState; readonly history: HistoryView };
  busy(): boolean;
  command(command: Record<string, unknown>): Promise<RelayMessage>;
  change(part: { transcript?: TranscriptState; history?: HistoryView }): void;
  reload(): void;
}

const NO_ORIGINS: ReadonlyMap<string, ToolOrigin> = new Map();

export class HistoryPaging {
  private pages: Page[] = [];
  private earlier: Earlier | null = null;
  private startsAt: string | null = null;
  private projected = 0;
  private origins = NO_ORIGINS;
  private failed: Fetch | null = null;
  private epoch = 0;
  private lookingBack = false;
  private unpaged = false;

  constructor(private readonly chat: PagedChat) {}

  attaches(): { historyPaging: boolean } {
    if (this.lookingBack) this.unpaged = true;
    return { historyPaging: !this.unpaged };
  }

  load(snapshot: RelayMessage, transcript: TranscriptState, show: (transcript: TranscriptState, history: HistoryView) => void): void {
    const goesOn = this.lookingBack && this.unpaged;
    this.lookingBack = false;
    this.epoch++;
    this.failed = null;
    const read = this.install(snapshot, transcript);
    show(read, { older: this.hasOlder(), status: null });
    const chunk = this.pages[0] ? initialChunk(this.pages[0]) : null;
    if (chunk) this.fetch(chunk);
    else if (goesOn) this.older();
  }

  older(): void {
    const { status, history } = this.chat.view();
    if (history.status !== null || status !== 'live') return;
    const oldest = this.pages[0];
    const fetch = oldest ? olderFetch(oldest) : null;
    if (fetch) return this.fetch(fetch);
    if (!this.hasOlder()) return;
    if (this.earlier?.before != null) return this.fetch({ kind: 'earlier', before: this.earlier.before });
    this.lookingBack = true;
    this.say({ older: true, status: 'loading' });
    this.settled();
  }

  retry(): void {
    if (this.failed && this.chat.view().status === 'live') this.fetch(this.failed);
  }

  settled(): void {
    if (!this.lookingBack || this.unpaged || this.chat.view().status !== 'live' || this.chat.busy()) return;
    this.chat.reload();
  }

  private hasOlder(): boolean {
    const oldest = this.pages[0];
    if (!oldest) return false;
    if (oldest.bounds.before != null) return true;
    if (this.earlier) return this.earlier.before !== null;
    const compaction = compactionAt(oldest.messages);
    return compaction !== null && compaction !== this.startsAt;
  }

  private install(snapshot: RelayMessage, transcript: TranscriptState): TranscriptState {
    const kept = this.earlier;
    this.earlier = null;
    const page = wholePage(snapshot) ?? parsePage(snapshot);
    if (!page || page.bounds.after != null) {
      this.pages = [];
      this.projected = 0;
      this.origins = NO_ORIGINS;
      this.unpaged = false;
      return transcript;
    }
    this.pages = [page];
    const window = windowOf(page.messages, true, page.bounds.start);
    this.projected = window.items.length;
    this.origins = window.origins;
    if (!this.unpaged) return transcript;
    const found = earlierOf(snapshot);
    if (!found) {
      this.startsAt = compactionAt(page.messages);
      this.unpaged = false;
      return transcript;
    }
    if (!kept || kept.file !== found.file || kept.start !== found.start) {
      this.earlier = found;
      return transcript;
    }
    this.earlier = kept;
    return this.withPages(transcript);
  }

  private withPages(transcript: TranscriptState): TranscriptState {
    const earlier = this.earlier?.messages ?? [];
    const window = windowOf([...earlier, ...this.pages.flatMap((page) => page.messages)], true, this.pages[0].bounds.start - earlier.length);
    const items = keepShown(transcript.items.slice(0, this.projected), this.origins, window.items, window.origins);
    const next = { ...transcript, items: [...items, ...transcript.items.slice(this.projected)] };
    this.projected = items.length;
    this.origins = window.origins;
    return next;
  }

  private fetch(fetch: Fetch): void {
    const epoch = ++this.epoch;
    this.failed = null;
    this.say({ older: this.chat.view().history.older, status: 'loading' });
    const came = (data: unknown) => {
      if (epoch === this.epoch && this.chat.view().status === 'live') this.took(fetch, data);
    };
    this.chat.command(fetchCommand(fetch)).then(
      (record) => came(record.data),
      () => came(null),
    );
  }

  private took(fetch: Fetch, data: unknown): void {
    const next = fetch.kind === 'earlier' ? this.tookEarlier(data) : this.tookPage(fetch, data);
    if (next === 'failed') {
      this.failed = fetch;
      this.say({ older: this.chat.view().history.older, status: 'retry' });
    } else if (next) this.fetch(next);
    else this.say({ older: this.hasOlder(), status: null });
  }

  private tookEarlier(data: unknown): Fetch | 'failed' | null {
    const earlier = this.earlier && withPageBefore(this.earlier, data);
    if (!earlier) return 'failed';
    this.earlier = earlier;
    const shown = this.projected;
    this.chat.change({ transcript: this.withPages(this.chat.view().transcript) });
    return this.projected === shown && earlier.before !== null ? { kind: 'earlier', before: earlier.before } : null;
  }

  private tookPage(fetch: Exclude<Fetch, { kind: 'earlier' }>, data: unknown): Fetch | 'failed' | null {
    const oldest = this.pages[0];
    const page = fetch.kind === 'chunk' ? fillChunk(fetch.page, data, fetch.offset) : parsePage(data);
    if (!page || (fetch.kind === 'page' && !(oldest && adjacentBefore(oldest, page)))) return 'failed';
    const chunk = fetch.kind === 'page' ? initialChunk(page) : null;
    if (chunk) return chunk;
    this.pages = fetch.kind === 'chunk' && fetch.page === oldest ? [page] : [page, ...this.pages];
    this.chat.change({ transcript: this.withPages(this.chat.view().transcript) });
    return null;
  }

  private say(history: HistoryView): void {
    const now = this.chat.view().history;
    if (now.older !== history.older || now.status !== history.status) this.chat.change({ history });
  }
}

function keepShown(shown: readonly Item[], shownOrigins: ReadonlyMap<string, ToolOrigin>, built: readonly Item[], builtOrigins: ReadonlyMap<string, ToolOrigin>): Item[] {
  const byCall = new Map<string, ToolItem>();
  const byResult = new Map<number, ToolItem>();
  for (const item of shown) {
    if (item.kind !== 'tool') continue;
    const origin = shownOrigins.get(item.key);
    if (!origin || origin.callId !== item.callId) continue;
    if (origin.call !== null) byCall.set(origin.call, item);
    else if (origin.result !== null) byResult.set(origin.result, item);
  }
  return built.map((item) => {
    if (item.kind !== 'tool') return item;
    const origin = builtOrigins.get(item.key);
    if (!origin) return item;
    const same = origin.call !== null ? byCall.get(origin.call) : undefined;
    if (same && same.callId === item.callId) return { ...same, key: item.key };
    const alone = origin.result !== null ? byResult.get(origin.result) : undefined;
    if (alone && alone.callId === item.callId) return { ...alone, key: item.key, name: item.name || alone.name, args: item.args };
    return item;
  });
}
