import { terminalPage } from '../page';
import { runPage } from '../../testing/terminal/testPage';

const ROW = 16;
type Page = ReturnType<typeof runPage>;

const open = (over: Partial<Page['mode']> = {}): Page => {
  const page = runPage({ viewportY: 500 });
  Object.assign(page.mode, over);
  return page;
};
const total = (page: Page) => page.scrolled.reduce((sum, rows) => sum + rows, 0);

function drag(page: Page, ...ys: number[]) {
  page.touch('start', 0, [100, 200]);
  ys.forEach((y, i) => {
    page.touch('move', (i + 1) * 16, [100, y]);
    page.draw((i + 1) * 16);
  });
  return page.touch('end', ys.length * 16 + 300);
}

function flick(page: Page, rows = 12) {
  page.touch('start', 0, [100, 100]);
  for (let i = 1; i <= 4; i++) {
    page.touch('move', i * 16, [100, 100 + (rows * ROW * i) / 4]);
    page.draw(i * 16);
  }
  page.touch('end', 64);
}

function coast(page: Page, from = 80, most = 1000) {
  let frames = 0;
  while (frames < most && page.draw(from + frames * 16)) frames++;
  return frames;
}

describe('dragging a finger over the terminal', () => {
  it('scrolls the history a row for each row of finger, both ways, keeping what is left over', () => {
    const page = open();
    drag(page, 200 + ROW, 200 + 2.5 * ROW, 200 + 3 * ROW, 200 + 1.5 * ROW, 200);
    expect(page.scrolled).toEqual([-1, -1, -1, 1, 2]);
    expect(page.posted.map((m) => m.type)).toEqual(['ready']);
    expect(page.wheels).toEqual([]);
  });

  it('scrolls once a frame however far or often the finger moved', () => {
    const page = open();
    page.touch('start', 0, [100, 200]);
    page.touch('move', 4, [100, 230]);
    page.touch('move', 8, [100, 200 + 5 * ROW]);
    expect(page.scrolled).toEqual([]);
    page.draw(16);
    expect(page.scrolled).toEqual([-5]);
    expect(page.draw(32)).toBe(false);
  });

  it.each([
    ['the alternate screen', { buffer: 'alternate' }],
    ['a program that asked for the mouse', { mouse: 'vt200' }],
    ['one that follows its drags', { mouse: 'drag' }],
    ['one that follows every move', { mouse: 'any', buffer: 'alternate' }],
  ])('gives %s a wheel line for each row, where the finger came down, sent as one message', (_, mode) => {
    const page = open(mode);
    drag(page, 200 + 3 * ROW, 200 + 2 * ROW);
    expect(page.wheels).toEqual([-1, -1, -1, 1].map((deltaY) => ({ deltaY, deltaMode: 1, clientX: 100, clientY: 200, cancelable: true })));
    expect(page.scrolled).toEqual([]);
    expect(page.posted.slice(1)).toEqual([
      { type: 'input', data: 'UUU' },
      { type: 'input', data: 'D' },
    ]);
    page.type('x');
    expect(page.posted.slice(3)).toEqual([{ type: 'input', data: 'x' }]);
  });

  it('scrolls the history of a program that only asked for clicks, as a wheel does', () => {
    const page = open({ mouse: 'x10' });
    drag(page, 200 + 2 * ROW);
    expect(page.scrolled).toEqual([-2]);
  });

  it('is never a tap, whatever its direction', () => {
    expect(drag(open(), 200 + 9)).toBe(true);
    const sideways = open();
    sideways.touch('start', 0, [100, 200]);
    sideways.touch('move', 16, [110, 200]);
    expect(sideways.touch('end', 32)).toBe(true);
    expect(sideways.calls).toEqual([]);
  });

  it('leaves a tap to the browser, with the little a finger moves in one', () => {
    const page = open();
    expect(drag(page, 205)).toBe(false);
    expect(page.scrolled).toEqual([]);
  });

  it('leaves a long press alone, and what the finger does after it', () => {
    const page = open();
    page.touch('start', 0, [100, 200]);
    page.touch('move', 600, [100, 300]);
    expect(page.draw(616)).toBe(false);
    expect(page.touch('end', 700)).toBe(false);
  });

  it('does nothing with two fingers, nor with the one left', () => {
    const page = open();
    page.touch('start', 0, [100, 200]);
    page.touch('start', 10, [100, 200], [200, 200]);
    page.touch('move', 26, [100, 300], [200, 300]);
    expect(page.touch('end', 40, [100, 300])).toBe(false);
    page.touch('move', 56, [100, 400]);
    expect(page.touch('end', 60)).toBe(false);
    expect(page.draw(76)).toBe(false);
  });
});

describe('inertia', () => {
  it('goes on after a flick, slower each time, and ends asking for no more frames', () => {
    const page = open();
    flick(page);
    const dragged = total(page);
    expect(dragged).toBe(-12);
    const frames = coast(page);
    expect(total(page)).toBeLessThan(dragged - 10);
    expect(frames).toBeLessThan(200);
    const [first, last] = [page.scrolled[4], page.scrolled[page.scrolled.length - 1]];
    expect(Math.abs(first)).toBeGreaterThan(Math.abs(last));
    expect(page.draw(9999)).toBe(false);
  });

  it('is not there when the finger rests before lifting, or lifts slowly', () => {
    const page = open();
    drag(page, 300, 400);
    expect(page.draw(1000)).toBe(false);
  });

  it('stops at a new touch, which is no tap and can drag at once', () => {
    const page = open();
    flick(page);
    coast(page, 80, 5);
    const before = total(page);
    page.touch('start', 160, [100, 300]);
    page.draw(176);
    expect(page.draw(192)).toBe(false);
    expect(total(page)).toBe(before);
    page.touch('move', 1200, [100, 300 + ROW]);
    page.draw(1216);
    expect(total(page)).toBe(before - 1);
    expect(page.touch('end', 1600)).toBe(true);
  });

  it('stops at the end of the history', () => {
    const page = runPage({ viewportY: 14 });
    flick(page);
    expect(coast(page)).toBeLessThan(10);
  });

  it('never goes from the history into a program that starts meanwhile, or back', () => {
    const page = open();
    flick(page);
    page.mode.buffer = 'alternate';
    coast(page);
    expect(page.wheels).toEqual([]);
  });

  it('catches up at most what was left when frames were held back', () => {
    const page = open();
    flick(page, 40);
    page.draw(80);
    page.draw(60_000);
    expect(page.draw(60_016)).toBe(false);
    expect(-total(page)).toBeLessThan(40 + (6 * 325) / ROW + 1);
  });
});

describe('the touch listeners', () => {
  it('are passive, except the one that says a drag was no tap', () => {
    const { listening } = open();
    expect(listening).toMatchObject({ touchstart: { passive: true }, touchmove: { passive: true }, touchend: { passive: false }, touchcancel: { passive: true } });
  });

  it('get every move: the browser pans and zooms nothing in the page', () => {
    expect(terminalPage()).toContain('overflow:hidden;touch-action:none}');
  });

  it('a cancelled touch leaves nothing moving', () => {
    const page = open();
    page.touch('start', 0, [100, 200]);
    page.touch('move', 16, [100, 300]);
    page.draw(16);
    page.touch('cancel', 20);
    expect(page.draw(32)).toBe(false);
  });

  it('keep xterm’s scroll bar from taking the finger', () => {
    const page = open();
    const down = (pointerType: string, bar: boolean) => {
      const stopPropagation = jest.fn();
      page.heard.pointerdown({ clientX: 100, clientY: 200, pointerType, target: { closest: (name: string) => (bar && name === '.scrollbar' ? {} : null) }, stopPropagation });
      return stopPropagation.mock.calls.length;
    };
    expect([down('touch', true), down('touch', false), down('mouse', true)]).toEqual([1, 0, 0]);
  });
});
