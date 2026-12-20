export type PageMessage = { type: 'write'; data: string } | { type: 'reset' };

/** The most output (UTF-16 code units, so at most 512 KiB of memory) held for a page that is not ready. */
export const PAGE_QUEUE_LIMIT = 256 * 1024;

/** How much of the newest output is kept when the limit is passed (cut in big steps, not on every write). */
export const PAGE_QUEUE_KEEP = 192 * 1024;

/** How far past the cut a line start or an escape sequence is looked for. */
const BOUNDARY_SCAN = 4096;

/**
 * Where to start keeping the newest `PAGE_QUEUE_KEEP` characters of `text` so the page reads them
 * as cleanly as it can.
 */
function keepFrom(text: string): number {
  const cut = text.length - PAGE_QUEUE_KEEP;
  const window = text.slice(cut, cut + BOUNDARY_SCAN);
  const line = window.indexOf('\n');
  if (line >= 0) return cut + line + 1;
  const escape = window.indexOf('\x1b');
  if (escape >= 0) return cut + escape;
  const unit = text.charCodeAt(cut);
  return unit >= 0xdc00 && unit <= 0xdfff ? cut + 1 : cut;
}

export class PageChannel {
  private queue: PageMessage[] = [];
  private open = false;
  private closed = false;

  /** `post` may come later (`setPost`): nothing is posted before `ready` anyway. */
  constructor(private post: (json: string) => void = () => undefined) {}

  setPost(post: (json: string) => void): void {
    this.post = post;
  }

  get isReady(): boolean {
    return this.open;
  }

  /** Characters of output waiting for the page. */
  get queued(): number {
    let total = 0;
    for (const message of this.queue) if (message.type === 'write') total += message.data.length;
    return total;
  }

  write(data: string): void {
    if (!data || this.closed) return;
    if (this.open) return this.post(JSON.stringify({ type: 'write', data }));
    const last = this.queue[this.queue.length - 1];
    if (last?.type === 'write') last.data += data;
    else this.queue.push({ type: 'write', data });
    const tail = this.queue[this.queue.length - 1] as { type: 'write'; data: string };
    if (tail.data.length > PAGE_QUEUE_LIMIT) {
      // Too much to show: the oldest goes, and the page starts clean.
      this.queue = [{ type: 'reset' }, { type: 'write', data: tail.data.slice(keepFrom(tail.data)) }];
    }
  }

  reset(): void {
    if (this.closed) return;
    if (this.open) return this.post(JSON.stringify({ type: 'reset' }));
    this.queue = [{ type: 'reset' }];
  }

  /** The page loaded: send what waited. */
  ready(): void {
    if (this.closed) return;
    this.open = true;
    const queued = this.queue;
    this.queue = [];
    for (const message of queued) this.post(JSON.stringify(message));
  }

  /** The page went away (reloaded): queue again until it is back. */
  unready(): void {
    this.open = false;
  }

  /** The page was given up: drop what waits and everything after. */
  close(): void {
    this.closed = true;
    this.open = false;
    this.queue = [];
  }
}
