import { terminalPage } from '../../terminal/page';

export interface PageRow {
  text: string;
  wrapped?: boolean;
}

interface Cell {
  chars: string;
  width: number;
}

export interface PageLink {
  text: string;
  range: { start: { x: number; y: number }; end: { x: number; y: number } };
  activate(event: unknown, text: string): void;
}

const wide = (char: string) => /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uff00-\uff60]/.test(char) || char.length > 1;

function cellsOf(text: string, cols: number): Cell[] {
  const cells: Cell[] = [];
  for (const char of Array.from(text)) {
    if (/[\u0300-\u036f]/.test(char)) {
      cells[cells.length - 1].chars += char;
      continue;
    }
    cells.push({ chars: char === ' ' ? '' : char, width: wide(char) ? 2 : 1 });
    if (wide(char)) cells.push({ chars: '', width: 0 });
  }
  while (cells.length < cols) cells.push({ chars: '', width: 1 });
  return cells;
}

export function bridgeScript(html: string): string {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  return scripts[scripts.length - 1];
}

export function runPage({ rows = [], cols = 80, height = 24, viewportY = 0 }: { rows?: PageRow[]; cols?: number; height?: number; viewportY?: number } = {}) {
  const posted: any[] = [];
  const calls: string[] = [];
  const read: number[] = [];
  const lines = rows.map((row) => ({ isWrapped: !!row.wrapped, cells: cellsOf(row.text, cols) }));
  const state = { options: null as any, provider: null as any, selection: false };
  const moves: { x: number; y: number; bubbles: boolean }[] = [];
  const heard: Record<string, (event: any) => void> = {};
  const listening: Record<string, any> = {};
  const wheels: any[] = [];
  const scrolled: number[] = [];
  const mode = { mouse: 'none', buffer: 'normal' };
  const around: Record<string, (event: any) => void> = {};
  const grips: { className: string; style: Record<string, string> }[] = [];
  const markers: { line: number; isDisposed: boolean; dispose(): void }[] = [];
  const picked = { from: 0, length: 0 };
  let onSelection = () => {};
  let terminal: any = null;
  const pick = (from: number, length: number) => {
    Object.assign(picked, { from, length });
    onSelection();
  };
  const isPicked = () => state.selection || picked.length > 0;
  const holder = {
    addEventListener: (type: string, listener: (event: any) => void, options: any) => (around[(options === true || options?.capture ? 'capture ' : 'bubble ') + type] = listener),
    appendChild: (element: any) => grips.push(element),
  };
  let frame: ((now: number) => void) | null = null;
  let onData = (_data: string) => {};
  const screenElement = {
    getBoundingClientRect: () => ({ left: 10, top: 20, bottom: 20 + height * 16, width: cols * 8, height: height * 16 }),
    dispatchEvent: (event: any) => moves.push({ x: event.init.clientX, y: event.init.clientY, bubbles: event.init.bubbles }),
  };
  const shown = (y: number, from: number, to: number) =>
    lines[y].cells
      .slice(from, to)
      .map((cell) => (cell.width ? cell.chars || ' ' : ''))
      .join('')
      .trimEnd();
  const selected = () => {
    const end = picked.from + picked.length;
    let text = '';
    for (let y = Math.floor(picked.from / cols); y * cols < end; y++) {
      if (text && !lines[y].isWrapped) text += '\n';
      text += shown(y, Math.max(0, picked.from - y * cols), Math.min(cols, end - y * cols));
    }
    return text;
  };
  const trim = (count: number) => {
    lines.splice(0, count);
    for (const marker of markers) if (!marker.isDisposed && (marker.line -= count) < 0) marker.dispose();
    picked.from = Math.max(picked.from % cols, picked.from - count * cols);
  };
  const remove = (row: number, count: number) => {
    lines.splice(row, count);
    for (const marker of markers) {
      if (marker.isDisposed || marker.line < row) continue;
      if (marker.line < row + count) marker.dispose();
      else marker.line -= count;
    }
  };
  const insert = (row: number, count: number) => {
    lines.splice(row, 0, ...Array.from({ length: count }, () => ({ isWrapped: false, cells: cellsOf('', cols) })));
    for (const marker of markers) if (!marker.isDisposed && marker.line >= row) marker.line += count;
  };
  const field = { inputMode: '' };
  const mice: string[] = [];
  let keyboard = false;
  const body = {};
  const document = {
    activeElement: body as object,
    hasFocus: () => true,
    getElementById: (id: string) => (id === 't' ? holder : { textContent: JSON.stringify({ fontSize: 13 }) }),
    createElement: () => ({ className: '', style: {} }),
  };
  const tell = (type: string): boolean => {
    let heardByXterm = true;
    around[`capture ${type}`]?.({ target: field, preventDefault: () => {}, stopPropagation: () => (heardByXterm = false) });
    return heardByXterm;
  };
  const browserLongPress = () => {
    if (document.activeElement === field) {
      document.activeElement = body;
      keyboard = false;
      if (tell('blur')) calls.push('blur');
    }
    tell('contextmenu');
  };
  const browserTap = () => {
    for (const type of ['mousemove', 'mousedown', 'mouseup', 'click']) {
      if (!tell(type)) continue;
      mice.push(type);
      if (type !== 'mousedown') continue;
      terminal.clearSelection();
      terminal.focus();
    }
  };
  class Terminal {
    rows = height;
    cols = cols;
    modes = {
      applicationCursorKeysMode: false,
      get mouseTrackingMode() {
        return mode.mouse;
      },
    };
    element = {
      addEventListener: (type: string, listener: (event: any) => void, options: any) => {
        heard[type] = listener;
        listening[type] = options;
      },
      dispatchEvent: (event: any) => {
        wheels.push(event.init);
        onData(event.init.deltaY < 0 ? 'U' : 'D');
      },
      querySelector: () => screenElement,
    };
    buffer = {
      active: {
        viewportY,
        baseY: viewportY,
        cursorY: 0,
        get length() {
          return lines.length;
        },
        get type() {
          return mode.buffer;
        },
        getLine: (y: number) => {
          read.push(y);
          const line = lines[y];
          return line && { isWrapped: line.isWrapped, length: cols, translateToString: () => shown(y, 0, cols), getCell: (x: number) => line.cells[x] && { getChars: () => line.cells[x].chars, getWidth: () => line.cells[x].width } };
        },
      },
    };
    constructor(options: any) {
      terminal = this;
      state.options = options;
    }
    loadAddon() {}
    open() {}
    onData(listener: (data: string) => void) {
      onData = listener;
    }
    scrollLines(rows: number) {
      const { active } = this.buffer;
      scrolled.push(rows);
      active.viewportY = Math.max(0, Math.min(viewportY, active.viewportY + rows));
    }
    onResize() {}
    registerLinkProvider(provider: any) {
      state.provider = provider;
    }
    hasSelection() {
      return isPicked();
    }
    select(column: number, row: number, length: number) {
      pick(row * cols + column, length);
    }
    clearSelection() {
      state.selection = false;
      pick(0, 0);
    }
    getSelection() {
      return selected();
    }
    getSelectionPosition() {
      const at = (offset: number, end: boolean) => ({ x: end ? ((offset - 1) % cols) + 1 : offset % cols, y: Math.floor((end ? offset - 1 : offset) / cols) });
      return picked.length ? { start: at(picked.from, false), end: at(picked.from + picked.length, true) } : undefined;
    }
    onSelectionChange(listener: () => void) {
      onSelection = listener;
    }
    onRender() {}
    registerMarker(offset: number) {
      const marker = { line: this.buffer.active.baseY + this.buffer.active.cursorY + offset, isDisposed: false, dispose: () => void Object.assign(marker, { isDisposed: true, line: -1 }) };
      markers.push(marker);
      return marker;
    }
    write(_data: string, parsed?: () => void) {
      parsed?.();
    }
    textarea = field;
    focus() {
      if (document.activeElement === field) return;
      document.activeElement = field;
      keyboard = field.inputMode !== 'none';
      if (tell('focus')) calls.push('focus');
    }
    blur() {
      calls.push('blur');
    }
  }
  const window: any = { ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) }, addEventListener() {}, open: () => ({}) };
  const FitAddon = { FitAddon: class { fit() {} } };
  class MouseEvent {
    constructor(
      readonly type: string,
      readonly init: any,
    ) {}
  }
  const requestAnimationFrame = (next: (now: number) => void) => {
    if (frame) throw new Error('a frame was already asked for');
    frame = next;
    return 1;
  };
  new Function('window', 'document', 'Terminal', 'FitAddon', 'MouseEvent', 'WheelEvent', 'requestAnimationFrame', bridgeScript(terminalPage()))(window, document, Terminal, FitAddon, MouseEvent, MouseEvent, requestAnimationFrame);
  const touch = (type: 'start' | 'move' | 'end' | 'cancel', time: number, ...points: [number, number][]): boolean => {
    if (type === 'start') around['capture pointerdown']?.({});
    let stopped = false;
    const event = {
      timeStamp: time,
      touches: points.map(([clientX, clientY]) => ({ clientX, clientY })),
      defaultPrevented: false,
      preventDefault: () => void (event.defaultPrevented = true),
      stopPropagation: () => void (stopped = true),
    };
    for (const listener of [around[`capture touch${type}`], heard[`touch${type}`], around[`bubble touch${type}`]]) if (!stopped) listener?.(event);
    return event.defaultPrevented;
  };
  const draw = (now: number): boolean => {
    const next = frame;
    frame = null;
    next?.(now);
    return !!next;
  };
  const linksAt = (row: number): PageLink[] => {
    let links: PageLink[] | undefined;
    state.provider.provideLinks(row + 1, (found: PageLink[] | undefined) => (links = found));
    return links ?? [];
  };
  const tapped = (row: number) => {
    const from = posted.length;
    for (const link of linksAt(row)) link.activate({}, link.text);
    return posted.slice(from);
  };
  return { posted, calls, window, state, read, moves, heard, listening, around, grips, trim, remove, insert, selected, browserLongPress, browserTap, mice, isFocused: () => document.activeElement === field, field, keyboard: () => keyboard,
    hideKeyboard: () => (keyboard = false), terminal: () => terminal, mode, wheels, scrolled, touch, draw, type: (data: string) => onData(data), linksAt, tapped };
}
