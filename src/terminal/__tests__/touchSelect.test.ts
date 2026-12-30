import { fakeTimeHere } from '../../testing/fakeTimeHere';
import { bridgeScript, runPage, type PageRow } from '../../testing/terminal/testPage';
import { terminalPage } from '../page';

fakeTimeHere();

const COL = 8;
const ROW = 16;
type Page = ReturnType<typeof runPage>;
type Point = [number, number];

const at = (row: number, column: number): Point => [10 + column * COL + COL / 2, 20 + row * ROW + ROW / 2];
const open = (rows: (string | PageRow)[], over: Parameters<typeof runPage>[0] = {}) => runPage({ cols: 20, height: 6, rows: rows.map((row) => (typeof row === 'string' ? { text: row } : row)), ...over });
const told = (page: Page) => page.posted.filter((m) => m.type === 'selection').map((m) => m.on);

function hold(page: Page, point: Point) {
  page.touch('start', 0, point);
  jest.advanceTimersByTime(500);
}
const move = (page: Page, ...points: Point[]) => points.forEach((point, i) => page.touch('move', 516 + i * 16, point));
const lift = (page: Page) => page.touch('end', 900);
const press = (page: Page, point: Point) => {
  hold(page, point);
  return lift(page);
};
const tap = (page: Page, point: Point) => {
  page.touch('start', 2000, point);
  return page.touch('end', 2050);
};
const grip = (page: Page, side: 'start' | 'end'): Point => {
  const { style } = page.grips.find((g) => g.className.includes(side))!;
  return [parseFloat(style.left) + 9, parseFloat(style.top) + 9];
};
const pull = (page: Page, side: 'start' | 'end', columns: number, rows = 0) => {
  const [x, y] = grip(page, side);
  page.touch('start', 1000, [x, y]);
  page.touch('move', 1016, [x + columns * COL, y + rows * ROW]);
  return page.touch('end', 1032);
};

describe('a long press in the terminal', () => {
  it('selects the word under the finger, says so once, and is no tap', () => {
    const page = open(['cat src/app.ts "a b"']);
    page.touch('start', 0, at(0, 6));
    jest.advanceTimersByTime(499);
    expect(page.selected()).toBe('');
    jest.advanceTimersByTime(1);
    expect(page.selected()).toBe('src/app.ts');
    expect(lift(page)).toBe(true);
    expect(told(page)).toEqual([true]);
    expect(page.calls).toEqual([]);
  });

  it('takes a word the terminal wrapped, and one of wide characters, whole', () => {
    const page = open(['say averylongwordtha', { text: 'twraps on', wrapped: true }, 'a 你好 b']);
    press(page, at(1, 2));
    expect(page.selected()).toBe('averylongwordthatwraps');
    page.window.__gn({ type: 'unselect' });
    press(page, at(2, 3));
    expect(page.selected()).toBe('你好');
  });

  it('takes the word beside a gap, and nothing where there is none', () => {
    const page = open(['ls  src', '']);
    press(page, at(0, 2));
    expect(page.selected()).toBe('ls');
    page.window.__gn({ type: 'unselect' });
    press(page, at(1, 10));
    expect(page.selected()).toBe('');
    expect(told(page)).toEqual([true, false]);
  });

  it('is none once the finger moved: that scrolls', () => {
    const page = open(['one two three'], { viewportY: 3 });
    page.touch('start', 0, at(3, 5));
    page.touch('move', 100, at(2, 5));
    page.draw(116);
    jest.advanceTimersByTime(600);
    expect(page.selected()).toBe('');
    expect(page.scrolled).toEqual([1]);
  });

  it('is none with two fingers', () => {
    const page = open(['one two three']);
    page.touch('start', 0, at(0, 5));
    page.touch('start', 50, at(0, 5), at(0, 10));
    jest.advanceTimersByTime(600);
    expect(page.selected()).toBe('');
  });

  it('extends without lifting, both ways, always keeping the word', () => {
    const page = open(['one two three', 'four 你好 six']);
    hold(page, at(0, 5));
    move(page, at(0, 9));
    expect(page.selected()).toBe('two th');
    move(page, at(0, 1));
    expect(page.selected()).toBe('ne two');
    move(page, at(1, 6));
    expect(page.selected()).toBe('two three\nfour 你');
    expect(lift(page)).toBe(true);
    expect(page.scrolled).toEqual([]);
    expect(told(page)).toEqual([true]);
  });
});

describe('with the terminal focused, when the browser’s own long press takes its focus', () => {
  it.each([
    ['before', 499],
    ['after', 501],
  ])('gives it back at once, unseen by the program, %s the word is selected', (_, when) => {
    const page = open(['one two three']);
    page.terminal().focus();
    page.window.__gn({ type: 'keyboard', up: true });
    page.touch('start', 0, at(0, 5));
    jest.advanceTimersByTime(when);
    page.browserLongPress();
    expect(page.isFocused()).toBe(true);
    jest.advanceTimersByTime(501 - when);
    expect(page.selected()).toBe('two');
    expect(lift(page)).toBe(true);
    expect(page.calls).toEqual(['focus']);
    expect(page.keyboard()).toBe(true);
  });

  it('gives it back without opening a keyboard that was closed; the tap that clears doesn’t either, the next one can', () => {
    const page = open(['one two three']);
    page.terminal().focus();
    page.hideKeyboard();
    page.window.__gn({ type: 'keyboard', up: false });
    page.touch('start', 0, at(0, 5));
    page.browserLongPress();
    expect([page.isFocused(), page.keyboard()]).toEqual([true, false]);
    jest.advanceTimersByTime(500);
    lift(page);
    expect(page.selected()).toBe('two');
    expect(tap(page, at(4, 15))).toBe(true);
    expect(page.field.inputMode).toBe('none');
    expect(tap(page, at(4, 15))).toBe(false);
    expect(page.field.inputMode).toBe('');
  });

  it('gives no focus to a terminal that had none', () => {
    const page = open(['one two three']);
    page.touch('start', 0, at(0, 5));
    page.browserLongPress();
    jest.advanceTimersByTime(500);
    expect(page.selected()).toBe('two');
    expect(page.isFocused()).toBe(false);
  });

  it('leaves alone a focus lost with no finger down', () => {
    const page = open(['one two three']);
    page.terminal().focus();
    page.browserLongPress();
    expect(page.isFocused()).toBe(false);
    expect(page.calls).toEqual(['focus', 'blur']);
  });
});

describe('with the tap iOS still sends after a touch the page kept, in a terminal just opened', () => {
  const tapThrough = (page: Page, point: Point) => {
    const kept = tap(page, point);
    page.browserTap();
    return kept;
  };

  it('keeps the word selected, takes no focus and tells the program nothing', () => {
    const page = open(['one two three']);
    press(page, at(0, 5));
    page.browserTap();
    expect(page.selected()).toBe('two');
    expect(told(page)).toEqual([true]);
    expect(page.isFocused()).toBe(false);
    expect(page.mice).toEqual([]);
  });

  it('keeps it after a handle moved too', () => {
    const page = open(['one two three', 'four five six']);
    press(page, at(0, 5));
    pull(page, 'end', 6);
    page.browserTap();
    expect(page.selected()).toBe('two three');
    expect(page.isFocused()).toBe(false);
  });

  it('only clears with a tap elsewhere; the next tap reaches xterm, which takes the focus', () => {
    const page = open(['one two three']);
    press(page, at(0, 5));
    page.browserTap();
    expect(tapThrough(page, at(4, 15))).toBe(true);
    expect([page.selected(), page.isFocused()]).toEqual(['', false]);
    expect(tapThrough(page, at(4, 15))).toBe(false);
    expect([page.isFocused(), page.keyboard()]).toEqual([true, true]);
    expect(page.mice).toEqual(['mousemove', 'mousedown', 'mouseup', 'click']);
  });
});

describe('the handles', () => {
  it('adjust either end afterwards', () => {
    const page = open(['one two three', 'four five six']);
    press(page, at(0, 5));
    expect(pull(page, 'end', 6)).toBe(true);
    expect(page.selected()).toBe('two three');
    pull(page, 'start', -4);
    expect(page.selected()).toBe('one two three');
    pull(page, 'end', -9, 1);
    expect(page.selected()).toBe('one two three\nfour');
  });

  it('swap when one passes the other, and never leave nothing selected', () => {
    const page = open(['one two three']);
    press(page, at(0, 5));
    pull(page, 'start', 3);
    expect(page.selected()).toBe('two');
    pull(page, 'start', 9);
    expect(page.selected()).toBe(' three');
  });

  it('take a finger in 44 dp around, the nearer one where they meet', () => {
    const page = open(['one two three']);
    press(page, at(0, 5));
    const [x, y] = grip(page, 'end');
    page.touch('start', 1000, [x + 34, y + 34]);
    page.touch('move', 1016, [x + 34 + 6 * COL, y + 34]);
    page.touch('end', 1032);
    expect(page.selected()).toBe('two three');
    press(page, at(0, 1));
    pull(page, 'start', 1);
    expect(page.selected()).toBe('ne');
  });

  it('never cut a wide character', () => {
    const page = open(['a 你好 b']);
    press(page, at(0, 3));
    pull(page, 'end', -1);
    expect(page.selected()).toBe('你好');
    pull(page, 'end', -2);
    expect(page.selected()).toBe('你');
  });

  it('show only for rows in view', () => {
    const page = open(['one', 'two', 'x', 'x', 'x', 'x', 'x', 'x'], { viewportY: 0 });
    press(page, at(0, 1));
    expect(page.grips.map((g) => g.style.display)).toEqual(['block', 'block']);
    page.window.__gn({ type: 'unselect' });
    expect(page.grips.map((g) => g.style.display)).toEqual(['none', 'none']);
  });
});

describe('at the edges', () => {
  const rows = Array.from({ length: 30 }, (_, i) => `row${i} end`);

  it('scrolls the history while the finger stays there, and stops when it leaves or lifts', () => {
    const page = open(rows, { viewportY: 24 });
    hold(page, at(2, 1));
    move(page, [30, 15]);
    jest.advanceTimersByTime(500);
    const up = page.scrolled.length;
    expect(up).toBeGreaterThan(5);
    expect(page.scrolled.every((n) => n < 0)).toBe(true);
    expect(page.selected()).toMatch(/end\n[\s\S]*row26$/);
    expect(page.selected().split('\n').length).toBeGreaterThan(up);
    move(page, at(3, 1));
    jest.advanceTimersByTime(500);
    expect(page.scrolled).toHaveLength(up);
    move(page, [30, 20 + 6 * ROW + 40]);
    jest.advanceTimersByTime(100);
    expect(page.scrolled.at(-1)).toBeGreaterThan(1);
    const down = page.scrolled.length;
    lift(page);
    jest.advanceTimersByTime(500);
    expect(page.scrolled).toHaveLength(down);
  });

  it('doesn’t scroll for a long press on the last row that never moved', () => {
    const page = open(rows, { viewportY: 24 });
    hold(page, [30, 20 + 6 * ROW - 1]);
    jest.advanceTimersByTime(500);
    expect(page.scrolled).toEqual([]);
  });
});

describe('with something selected', () => {
  it('a tap elsewhere only clears it; the next one is a tap', () => {
    const page = open(['one two three']);
    press(page, at(0, 1));
    expect(tap(page, at(4, 15))).toBe(true);
    expect(page.selected()).toBe('');
    expect(told(page)).toEqual([true, false]);
    expect(tap(page, at(4, 15))).toBe(false);
  });

  it('a drag scrolls and keeps it', () => {
    const page = open(Array.from({ length: 30 }, () => 'one two'), { viewportY: 24 });
    press(page, at(0, 1));
    page.touch('start', 2000, at(4, 15));
    page.touch('move', 2016, at(5, 15));
    page.draw(2032);
    expect(page.touch('end', 2400)).toBe(true);
    expect(page.scrolled).toEqual([-1]);
    expect(page.selected()).toBe('one');
  });

  it('xterm clearing it (typing) is told to the app', () => {
    const page = open(['one two three']);
    press(page, at(0, 1));
    page.terminal().clearSelection();
    expect(told(page)).toEqual([true, false]);
    expect(page.grips.map((g) => g.style.display)).toEqual(['none', 'none']);
  });

  it('what xterm selects by itself counts too, unless it is only spaces', () => {
    const page = open(['one   two']);
    page.terminal().select(6, 0, 3);
    expect(told(page)).toEqual([true]);
    page.terminal().select(3, 0, 3);
    expect(page.terminal().hasSelection()).toBe(false);
    expect(told(page)).toEqual([true, false]);
  });

  it('a program that asked for the mouse gets no report of any of it', () => {
    const page = open(['one two three']);
    Object.assign(page.mode, { mouse: 'any', buffer: 'alternate' });
    hold(page, at(0, 5));
    move(page, at(0, 12), at(0, 9));
    expect(lift(page)).toBe(true);
    pull(page, 'end', 3);
    expect(tap(page, at(3, 3))).toBe(true);
    expect(page.wheels).toEqual([]);
    expect(page.posted.filter((m) => m.type === 'input')).toEqual([]);
  });

  it('new output keeps it on its rows while they exist', () => {
    const page = open(['one two', 'three four', 'five six', 'seven', 'eight']);
    hold(page, at(1, 1));
    move(page, at(2, 2));
    lift(page);
    expect(page.selected()).toBe('three four\nfiv');
    const pushed = (rows: number) => {
      page.trim(rows);
      page.window.__gn({ type: 'write', data: 'x' });
    };
    pushed(1);
    expect(page.selected()).toBe('three four\nfiv');
    pushed(1);
    expect(page.selected()).toBe('fiv');
    pushed(1);
    expect(page.selected()).toBe('');
    expect(told(page)).toEqual([true, false]);
  });

  describe('when a program changes rows in place', () => {
    const picked = () => {
      const page = open(['zero', 'one two', 'three four', 'five six', 'seven']);
      hold(page, at(2, 1));
      move(page, at(3, 2));
      lift(page);
      expect(page.selected()).toBe('three four\nfiv');
      return page;
    };
    const wrote = (page: Page) => page.window.__gn({ type: 'write', data: 'x' });

    it.each([
      ['its first row', 2, 1],
      ['its first row and the one above', 1, 2],
      ['its last row', 3, 1],
    ])('is let go once %s was taken out, never taking rows nobody chose', (_what, row, count) => {
      const page = picked();
      page.remove(row, count);
      wrote(page);
      expect(page.selected()).toBe('');
      expect(told(page)).toEqual([true, false]);
    });

    it('follows its rows when others go or come above it, also after old ones were pushed out', () => {
      const page = picked();
      page.remove(0, 1);
      wrote(page);
      expect(page.selected()).toBe('three four\nfiv');
      page.insert(0, 2);
      wrote(page);
      expect(page.selected()).toBe('three four\nfiv');
      page.trim(1);
      wrote(page);
      expect(page.selected()).toBe('three four\nfiv');
      page.remove(2, 1);
      wrote(page);
      expect(page.selected()).toBe('');
    });
  });

  it('new output under a dragging finger doesn’t move where it began', () => {
    const page = open(['zero', 'one two', 'three four', 'five six']);
    hold(page, at(1, 5));
    move(page, at(2, 2));
    page.trim(1);
    page.window.__gn({ type: 'write', data: 'x' });
    move(page, at(1, 4));
    expect(page.selected()).toBe('two\nthree');
  });
});

describe('what the app asks', () => {
  const answers = (page: Page) => page.posted.filter((m) => m.type === 'copy');

  it('gets the text only when it asks for it, wrapped rows joined', () => {
    const page = open(['say averylongwordtha', { text: 'twraps on', wrapped: true }]);
    press(page, at(0, 6));
    expect(answers(page)).toEqual([]);
    page.window.__gn({ type: 'copy', id: 7 });
    expect(answers(page)).toEqual([{ type: 'copy', id: 7, text: 'averylongwordthatwraps' }]);
    expect(page.selected()).toBe('averylongwordthatwraps');
  });

  it('gets no text past the limit', () => {
    const page = open(Array.from({ length: 1400 }, () => 'x'.repeat(200)), { cols: 200 });
    page.window.__gn({ type: 'selectAll' });
    page.window.__gn({ type: 'copy', id: 1 });
    expect(answers(page)).toEqual([{ type: 'copy', id: 1, tooLong: true }]);
  });

  it('selects everything written, and lets go', () => {
    const page = open(['one two', '', 'three', '', '']);
    page.window.__gn({ type: 'selectAll' });
    expect(page.selected()).toBe('one two\n\nthree');
    page.window.__gn({ type: 'unselect' });
    expect(page.selected()).toBe('');
    expect(told(page)).toEqual([true, false]);
  });
});

it('is inert text of the page’s own script', () => {
  const script = bridgeScript(terminalPage());
  expect(script).toContain('var touchSelect =');
  expect(script).toMatch(/^[\x00-\x7f]*$/);
});
