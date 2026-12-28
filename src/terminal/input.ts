import { bytesToBase64, utf8Encode } from '../relay/bytes';

export function encodeInput(text: string): string {
  return bytesToBase64(utf8Encode(text));
}

export function applyCtrl(data: string): string {
  if (!data) return data;
  const first = data[0];
  const rest = data.slice(1);
  if (/^[a-zA-Z@[\\\]^_]$/.test(first)) return String.fromCharCode(first.toUpperCase().charCodeAt(0) - 0x40) + rest;
  if (first === ' ') return '\x00' + rest;
  if (first === '?') return '\x7f' + rest;
  return data;
}

export class CtrlLatch {
  private on = false;

  get active(): boolean {
    return this.on;
  }

  toggle(): void {
    this.on = !this.on;
  }

  consume(data: string): string {
    if (!this.on) return data;
    this.on = false;
    return applyCtrl(data);
  }
}

export type AccessoryKey = 'esc' | 'tab' | 'ctrl' | 'up' | 'down' | 'left' | 'right' | '|' | '/' | '-' | '~';

export const ACCESSORY_KEYS: { key: AccessoryKey; label: string; spoken: string }[] = [
  { key: 'esc', label: 'Esc', spoken: 'Esc' },
  { key: 'tab', label: 'Tab', spoken: 'Tab' },
  { key: 'ctrl', label: 'Ctrl', spoken: 'Ctrl' },
  { key: 'up', label: '↑', spoken: 'Up arrow' },
  { key: 'down', label: '↓', spoken: 'Down arrow' },
  { key: 'left', label: '←', spoken: 'Left arrow' },
  { key: 'right', label: '→', spoken: 'Right arrow' },
  { key: '|', label: '|', spoken: 'Pipe' },
  { key: '/', label: '/', spoken: 'Slash' },
  { key: '-', label: '-', spoken: 'Dash' },
  { key: '~', label: '~', spoken: 'Tilde' },
];

const ARROWS = { up: 'A', down: 'B', right: 'C', left: 'D' } as const;

export function keySequence(key: Exclude<AccessoryKey, 'ctrl'>, applicationCursor: boolean): string {
  switch (key) {
    case 'esc':
      return '\x1b';
    case 'tab':
      return '\t';
    case 'up':
    case 'down':
    case 'left':
    case 'right':
      return (applicationCursor ? '\x1bO' : '\x1b[') + ARROWS[key];
    default:
      return key;
  }
}
