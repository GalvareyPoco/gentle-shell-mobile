import type { OutgoingImage, QueuedMessage, UserItem } from './types';

interface Sent {
  text: string;
  images: readonly OutgoingImage[];
}

const MAX_SENT = 50;

export function deliveredAs(item: Pick<UserItem, 'text' | 'images'>, { text, images }: Pick<QueuedMessage, 'text' | 'images'>): boolean {
  return item.text === text || (!!images?.length && item.images.length > 0 && item.text.startsWith(`${text}\n\n`));
}

export class QueuedPhotos {
  private sent: Sent[] = [];
  private settled = false;

  add(text: string, images: readonly OutgoingImage[]): () => void {
    const entry = { text, images };
    this.sent = [...this.sent, entry].slice(-MAX_SENT);
    return () => {
      this.sent = this.sent.filter((s) => s !== entry);
    };
  }

  delivered(item: Pick<UserItem, 'text' | 'images'>): void {
    const at = this.sent.findIndex((s) => deliveredAs(item, s));
    if (at >= 0) this.sent.splice(at, 1);
  }

  settle(): void {
    this.settled = true;
  }

  begin(): void {
    if (this.settled) this.clear();
  }

  clear(): void {
    this.sent = [];
    this.settled = false;
  }

  claim(messages: readonly QueuedMessage[]): QueuedMessage[] {
    const out = [...messages];
    for (let i = out.length - 1; i >= 0; i--) {
      const at = this.sent.map((s) => s.text).lastIndexOf(out[i].text);
      if (at >= 0) out[i] = { ...out[i], images: this.sent.splice(at, 1)[0].images };
    }
    return out;
  }
}
