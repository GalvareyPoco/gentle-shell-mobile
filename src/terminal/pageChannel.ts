export type PageMessage = { type: 'write'; data: string } | { type: 'reset' };

export const PAGE_QUEUE_LIMIT = 256 * 1024;

export const PAGE_QUEUE_KEEP = 192 * 1024;

const BOUNDARY_SCAN = 4096;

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

  constructor(private post: (json: string) => void = () => undefined) {}

  setPost(post: (json: string) => void): void {
    this.post = post;
  }

  get isReady(): boolean {
    return this.open;
  }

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
      this.queue = [{ type: 'reset' }, { type: 'write', data: tail.data.slice(keepFrom(tail.data)) }];
    }
  }

  reset(): void {
    if (this.closed) return;
    if (this.open) return this.post(JSON.stringify({ type: 'reset' }));
    this.queue = [{ type: 'reset' }];
  }

  ready(): void {
    if (this.closed) return;
    this.open = true;
    const queued = this.queue;
    this.queue = [];
    for (const message of queued) this.post(JSON.stringify(message));
  }

  unready(): void {
    this.open = false;
  }

  close(): void {
    this.closed = true;
    this.open = false;
    this.queue = [];
  }
}
