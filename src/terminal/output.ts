import { base64ToBytes, decodeUtf8 } from '../relay/bytes';

export class OutputDecoder {
  private held = new Uint8Array(0);

  /** The text of one more chunk; what ends mid-character waits for the next. */
  push(base64: string): string {
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(base64);
    } catch {
      return '';
    }
    if (this.held.length) {
      const joined = new Uint8Array(this.held.length + bytes.length);
      joined.set(this.held);
      joined.set(bytes, this.held.length);
      bytes = joined;
    }
    const { text, pending } = decodeUtf8(bytes);
    this.held = pending ? bytes.slice(bytes.length - pending) : new Uint8Array(0);
    return text;
  }

  /** Forget a held partial character (the screen starts over). */
  reset(): void {
    this.held = new Uint8Array(0);
  }
}
