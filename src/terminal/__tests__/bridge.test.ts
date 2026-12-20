import { bytesToBase64 } from '../../relay/bytes';
import { FakeClock } from '../../testing/fakeClock';
import { ACCESSORY_KEYS, CtrlLatch, applyCtrl, encodeInput, keySequence } from '../input';
import { OutputDecoder } from '../output';
import { PAGE_QUEUE_KEEP, PAGE_QUEUE_LIMIT, PageChannel } from '../pageChannel';
import { RESIZE_DEBOUNCE_MS, ResizeDebouncer } from '../resize';

const b64 = (bytes: number[]) => bytesToBase64(new Uint8Array(bytes));

describe('OutputDecoder', () => {
  it('decodes each base64 chunk as UTF-8 text', () => {
    const out = new OutputDecoder();
    expect(out.push(b64([0x6c, 0x73, 0x0d, 0x0a]))).toBe('ls\r\n');
    expect(out.push('')).toBe('');
  });

  it('holds a multi-byte character split across chunks until it is whole', () => {
    const out = new OutputDecoder();
    // "h€!": € is E2 82 AC, cut after its first byte.
    expect(out.push(b64([0x68, 0xe2]))).toBe('h');
    expect(out.push(b64([0x82, 0xac, 0x21]))).toBe('€!');
  });

  it('holds a 4-byte character cut in three chunks', () => {
    const out = new OutputDecoder();
    expect(out.push(b64([0xf0]))).toBe('');
    expect(out.push(b64([0x9f, 0x98]))).toBe('');
    expect(out.push(b64([0x80, 0x20]))).toBe('😀 ');
  });

  it('replaces invalid bytes and drops a held partial character on reset', () => {
    const out = new OutputDecoder();
    expect(out.push(b64([0x61, 0xff, 0x62]))).toBe('a\uFFFDb');
    expect(out.push(b64([0xe2, 0x82]))).toBe('');
    out.reset();
    expect(out.push(b64([0x41]))).toBe('A');
  });

  it('a character that never completes becomes a replacement before the next one', () => {
    const out = new OutputDecoder();
    expect(out.push(b64([0xe2, 0x82]))).toBe('');
    expect(out.push(b64([0x41]))).toBe('\uFFFDA');
  });
});

describe('input encoding', () => {
  it('encodes typed text as base64 of its UTF-8 bytes', () => {
    expect(encodeInput('ls\r')).toBe('bHMN');
    expect(encodeInput('ñ')).toBe('w7E=');
    expect(encodeInput('😀')).toBe('8J+YgA==');
  });

  it('Ctrl turns a letter or one of @[\\]^_? and space into its control code', () => {
    expect(applyCtrl('c')).toBe('\x03');
    expect(applyCtrl('C')).toBe('\x03');
    expect(applyCtrl('a')).toBe('\x01');
    expect(applyCtrl('z')).toBe('\x1a');
    expect(applyCtrl('[')).toBe('\x1b');
    expect(applyCtrl('\\')).toBe('\x1c');
    expect(applyCtrl(']')).toBe('\x1d');
    expect(applyCtrl('^')).toBe('\x1e');
    expect(applyCtrl('_')).toBe('\x1f');
    expect(applyCtrl('@')).toBe('\x00');
    expect(applyCtrl(' ')).toBe('\x00');
    expect(applyCtrl('?')).toBe('\x7f');
  });

  it('Ctrl leaves other keys alone and applies to the first character only', () => {
    expect(applyCtrl('é')).toBe('é');
    expect(applyCtrl('1')).toBe('1');
    expect(applyCtrl('\x1b[A')).toBe('\x1b[A');
    expect(applyCtrl('dx')).toBe('\x04x');
    expect(applyCtrl('')).toBe('');
  });

  it('the Ctrl accessory key modifies the next input once, then lets go', () => {
    const ctrl = new CtrlLatch();
    expect(ctrl.active).toBe(false);
    expect(ctrl.consume('c')).toBe('c');
    ctrl.toggle();
    expect(ctrl.active).toBe(true);
    expect(ctrl.consume('c')).toBe('\x03');
    expect(ctrl.active).toBe(false);
    expect(ctrl.consume('c')).toBe('c');
    ctrl.toggle();
    ctrl.toggle();
    expect(ctrl.consume('d')).toBe('d');
  });

  it('a Ctrl-modified input is sent as its control byte', () => {
    const ctrl = new CtrlLatch();
    ctrl.toggle();
    expect(encodeInput(ctrl.consume('c'))).toBe('Aw==');
  });

  it('the accessory keys send what a terminal keyboard sends', () => {
    expect(ACCESSORY_KEYS.map((k) => k.label)).toEqual(['Esc', 'Tab', 'Ctrl', '↑', '↓', '←', '→', '|', '/', '-', '~']);
    expect(keySequence('esc', false)).toBe('\x1b');
    expect(keySequence('tab', false)).toBe('\t');
    expect(keySequence('up', false)).toBe('\x1b[A');
    expect(keySequence('down', false)).toBe('\x1b[B');
    expect(keySequence('right', false)).toBe('\x1b[C');
    expect(keySequence('left', false)).toBe('\x1b[D');
    // Application cursor mode (vim, less) wants SS3 arrows.
    expect(keySequence('up', true)).toBe('\x1bOA');
    expect(keySequence('left', true)).toBe('\x1bOD');
    expect(keySequence('|', false)).toBe('|');
    expect(keySequence('~', false)).toBe('~');
  });
});

describe('ResizeDebouncer', () => {
  it('sends only the last size once the screen stops changing', () => {
    const clock = new FakeClock();
    const sent: [number, number][] = [];
    const resize = new ResizeDebouncer(clock, (rows, cols) => sent.push([rows, cols]));
    resize.size(24, 80);
    clock.advance(RESIZE_DEBOUNCE_MS - 1);
    resize.size(30, 100);
    clock.advance(RESIZE_DEBOUNCE_MS - 1);
    expect(sent).toEqual([]);
    clock.advance(1);
    expect(sent).toEqual([[30, 100]]);
  });

  it('skips a size equal to the last one sent and sizes that are not a grid', () => {
    const clock = new FakeClock();
    const sent: [number, number][] = [];
    const resize = new ResizeDebouncer(clock, (rows, cols) => sent.push([rows, cols]));
    resize.size(24, 80);
    clock.advance(RESIZE_DEBOUNCE_MS);
    resize.size(24, 80);
    resize.size(0, 80);
    resize.size(24, Number.NaN);
    clock.advance(RESIZE_DEBOUNCE_MS);
    expect(sent).toEqual([[24, 80]]);
    expect(resize.current).toEqual({ rows: 24, cols: 80 });
  });

  it('sendNow sends the current size at once (after a re-attach), even if sent before', () => {
    const clock = new FakeClock();
    const sent: [number, number][] = [];
    const resize = new ResizeDebouncer(clock, (rows, cols) => sent.push([rows, cols]));
    resize.size(24, 80);
    clock.advance(RESIZE_DEBOUNCE_MS);
    resize.size(40, 120);
    resize.sendNow();
    clock.advance(RESIZE_DEBOUNCE_MS);
    expect(sent).toEqual([
      [24, 80],
      [40, 120],
    ]);
  });
});

describe('PageChannel', () => {
  it('queues until the page is ready, merging writes, then posts as it goes', () => {
    const posted: unknown[] = [];
    const page = new PageChannel((text) => posted.push(JSON.parse(text)));
    page.write('a');
    page.write('b');
    expect(posted).toEqual([]);
    page.ready();
    expect(posted).toEqual([{ type: 'write', data: 'ab' }]);
    page.write('d');
    expect(posted.at(-1)).toEqual({ type: 'write', data: 'd' });
    page.reset();
    expect(posted.at(-1)).toEqual({ type: 'reset' });
  });

  type Posted = { type: 'write'; data: string } | { type: 'reset' };
  const collect = () => {
    const posted: Posted[] = [];
    return { posted, page: new PageChannel((text) => posted.push(JSON.parse(text))) };
  };
  const isLowSurrogate = (s: string, at: number) => /[\uDC00-\uDFFF]/.test(s.charAt(at));

  it('holds at most PAGE_QUEUE_LIMIT characters while the page is not ready, keeping the newest lines', () => {
    expect(PAGE_QUEUE_LIMIT).toBe(256 * 1024);
    const { posted, page } = collect();
    let stream = '';
    for (let i = 0; i < 5000; i++) {
      const line = `\x1b[3${i % 8}m${i} héllo 😀 ${'x'.repeat(i % 90)}\x1b[0m\r\n`;
      stream += line;
      page.write(line);
      expect(page.queued).toBeLessThanOrEqual(PAGE_QUEUE_LIMIT);
    }
    expect(stream.length).toBeGreaterThan(PAGE_QUEUE_LIMIT);
    page.ready();
    // What was cut is replaced by a reset, then the newest output, whole lines from a line start.
    expect(posted.map((m) => m.type)).toEqual(['reset', 'write']);
    const tail = (posted[1] as { data: string }).data;
    expect(stream.endsWith(tail)).toBe(true);
    expect(tail.length).toBeGreaterThan(PAGE_QUEUE_KEEP - 200);
    expect(stream.charAt(stream.length - tail.length - 1)).toBe('\n');
    expect(tail.startsWith('\x1b[3')).toBe(true);
  });

  it('never starts the kept output inside a character or an escape sequence, even without newlines', () => {
    for (const unit of ['😀', '\x1b[31mred\x1b[0m😀', 'é😀\x1b]8;;https://e.x/\x07l\x1b]8;;\x07']) {
      for (const lead of ['', 'a', 'ab']) {
        const { posted, page } = collect();
        const stream = lead + unit.repeat(Math.ceil((PAGE_QUEUE_LIMIT + 10) / unit.length));
        page.write(stream.slice(0, 1000));
        page.write(stream.slice(1000));
        expect(page.queued).toBeLessThanOrEqual(PAGE_QUEUE_LIMIT);
        page.ready();
        expect(posted[0]).toEqual({ type: 'reset' });
        const tail = (posted[1] as { data: string }).data;
        expect(stream.endsWith(tail)).toBe(true);
        expect(isLowSurrogate(tail, 0)).toBe(false);
        if (unit.includes('\x1b')) expect(tail.charAt(0)).toBe('\x1b');
      }
    }
  });

  it('one write larger than the limit is cut the same way', () => {
    const { posted, page } = collect();
    const stream = 'line\n'.repeat(PAGE_QUEUE_LIMIT / 2);
    page.write(stream);
    expect(page.queued).toBeLessThanOrEqual(PAGE_QUEUE_LIMIT);
    page.ready();
    const tail = (posted[1] as { data: string }).data;
    expect(tail.startsWith('line\n')).toBe(true);
    expect(stream.endsWith(tail)).toBe(true);
  });

  it('a closed channel (the page was given up) holds and posts nothing more', () => {
    const { posted, page } = collect();
    page.write('kept?');
    page.close();
    expect(page.queued).toBe(0);
    for (let i = 0; i < 1000; i++) page.write('x'.repeat(1024));
    page.reset();
    expect(page.queued).toBe(0);
    page.ready();
    page.write('late');
    expect(posted).toEqual([]);
    expect(page.isReady).toBe(false);
  });

  it('a reset drops what was queued before it was shown', () => {
    const posted: unknown[] = [];
    const page = new PageChannel((text) => posted.push(JSON.parse(text)));
    page.write('old');
    page.reset();
    page.write('new');
    page.ready();
    expect(posted).toEqual([{ type: 'reset' }, { type: 'write', data: 'new' }]);
  });
});
