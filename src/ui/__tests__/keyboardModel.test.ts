import { after, firstDrawn, madeAgain, movesViews, noKeyboards, takesFrame, worthHearing, type Happening, type Keyboards, type Remembered } from '../keyboardModel';

const GONE: Remembered = { visible: false, top: null };
const STILL_UP: Remembered = { visible: true, top: 500 };
const BEGINS = { it: 'begins' } as const;
const HIDES = { it: 'hides' } as const;
const GOES = { it: 'goes' } as const;
const shows = (top: number | null) => ({ it: 'shows', top }) as const;
const returns = (remembered: Remembered) => ({ it: 'returns', remembered }) as const;

type Step = Happening<string> | { mounts: string; remembered: Remembered };

function run(steps: Step[], from: Keyboards<string> = noKeyboards()): Keyboards<string> {
  return steps.reduce(
    (now, step) => ('mounts' in step ? after(now, { it: 'comes', view: step.mounts, drawn: firstDrawn(now, step.remembered), remembered: step.remembered }) : after(now, step)),
    from,
  );
}
const mounts = (view: string, remembered = GONE): Step => ({ mounts: view, remembered });
const seenBy = (keyboards: Keyboards<string>, view = 'composer') => keyboards.views.get(view)?.keyboard;

describe('a screen made again', () => {
  it('takes no keyboard remembered from before, neither as a view comes nor on return, until one shows', () => {
    const begun = run([BEGINS, shows(500), BEGINS, mounts('composer', STILL_UP)]);
    expect(seenBy(begun)).toEqual({ is: 'leftOver' });
    const back = run([GOES, returns(STILL_UP)], begun);
    expect(seenBy(back)).toEqual({ is: 'away' });
    expect(seenBy(run([shows(480)], back))).toEqual({ is: 'up', top: 480, shown: 'here' });
    expect(seenBy(run([shows(480), mounts('sheet', { visible: true, top: 480 })], back), 'sheet')).toEqual({ is: 'up', top: 480, shown: 'before' });
  });

  it('a floating keyboard is not one that shows', () => {
    const floating = run([BEGINS, mounts('composer', STILL_UP), shows(null), mounts('sheet', STILL_UP)]);
    expect(seenBy(floating)).toEqual({ is: 'leftOver' });
    expect(seenBy(floating, 'sheet')).toEqual({ is: 'leftOver' });
  });

  it('hears a keyboard that shows before any view came', () => {
    const begun = run([BEGINS]);
    expect(worthHearing(begun)).toBe(true);
    const shown = run([shows(500)], begun);
    expect(worthHearing(shown)).toBe(false);
    expect(seenBy(run([mounts('composer', STILL_UP)], shown))).toEqual({ is: 'up', top: 500, shown: 'before' });
  });

  it('is told from the first one: only its animated frame is from before', () => {
    expect(madeAgain(run([BEGINS]))).toBe(false);
    expect(madeAgain(run([BEGINS, BEGINS]))).toBe(true);
  });
});

describe('Reanimated’s frame', () => {
  it.each([
    ['up', true, true, true],
    ['up', false, true, false],
    ['down', true, true, true],
    ['down', false, false, false],
    ['leftOver', true, true, false],
    ['leftOver', true, false, true],
    ['leftOver', false, false, false],
    ['away', true, false, false],
  ] as const)('%s, moved in this screen: %s, open: %s, is taken: %s', (is, moved, open, taken) => {
    expect(takesFrame(is, moved, open)).toBe(taken);
  });
});

describe('within one screen', () => {
  it('a view that comes over a keyboard really up is up at once, and each remembers whether it saw it show', () => {
    const both = run([BEGINS, mounts('composer'), shows(500), mounts('sheet', STILL_UP)]);
    expect(seenBy(both, 'sheet')).toEqual({ is: 'up', top: 500, shown: 'before' });
    const hidden = run([HIDES], both);
    expect(seenBy(hidden)).toEqual({ is: 'down' });
    expect(seenBy(hidden, 'sheet')).toEqual({ is: 'leftOver' });
  });

  it('a keyboard that starts to float stays the same one, with no top', () => {
    expect(seenBy(run([mounts('composer'), shows(500), shows(null)]))).toEqual({ is: 'up', top: null, shown: 'here' });
  });

  it('what changes nothing keeps the very state a view has drawn', () => {
    const up = run([mounts('composer'), shows(500)]);
    expect(seenBy(run([shows(500)], up))).toBe(seenBy(up));
  });

  it('is heard while there is a view, and no longer after the last one left', () => {
    const one = run([mounts('composer')]);
    expect(worthHearing(one)).toBe(true);
    expect(worthHearing(run([{ it: 'leaves', view: 'composer' }], one))).toBe(false);
  });
});

describe('back from the background', () => {
  const away = run([mounts('composer'), shows(500), GOES]);

  it('nothing is up while away, nor on return without a keyboard', () => {
    expect(seenBy(away)).toEqual({ is: 'away' });
    expect(seenBy(run([returns(GONE)], away))).toEqual({ is: 'away' });
  });

  it('one still up is taken, and a late hide brings it down without trusting the frame', () => {
    const back = run([returns(STILL_UP)], away);
    expect(seenBy(back)).toEqual({ is: 'up', top: 500, shown: 'away' });
    expect(seenBy(run([HIDES], back))).toEqual({ is: 'away' });
    expect(seenBy(run([shows(480), HIDES], back))).toEqual({ is: 'down' });
  });

  it('going twice counts once, and so does returning', () => {
    const shown = run([shows(500)], away);
    expect(seenBy(run([GOES], shown))).toEqual({ is: 'up', top: 500, shown: 'here' });
    const back = run([returns(STILL_UP)], away);
    expect(seenBy(run([returns(GONE)], back))).toBe(seenBy(back));
  });

  it('a view measures itself again as a keyboard shows and on the return, not on going, hiding or a second return', () => {
    const back = run([returns(STILL_UP)], away);
    expect(movesViews(away, shows(500), 'composer')).toBe(true);
    expect(movesViews(away, returns(GONE), 'composer')).toBe(true);
    expect(movesViews(back, returns(GONE), 'composer')).toBe(false);
    expect(movesViews(back, GOES, 'composer')).toBe(false);
    expect(movesViews(back, HIDES, 'composer')).toBe(false);
  });
});

describe('between a view’s first drawing and its listening', () => {
  const begun = run([BEGINS]);
  const listens = (drawnWith: Keyboards<string>, now: Keyboards<string>, before: Remembered, remembered: Remembered) =>
    seenBy(after(now, { it: 'comes', view: 'composer', drawn: firstDrawn(drawnWith, before), remembered }));

  it('one that showed is taken as shown here, and one that moved where it is now', () => {
    const shown = run([shows(500)], begun);
    expect(listens(begun, shown, GONE, STILL_UP)).toEqual({ is: 'up', top: 500, shown: 'here' });
    expect(listens(shown, run([shows(480)], shown), STILL_UP, { visible: true, top: 480 })).toEqual({ is: 'up', top: 480, shown: 'here' });
  });

  it('one that hid is let go, and one that stayed is still one from before', () => {
    const shown = run([shows(500)], begun);
    expect(listens(shown, run([HIDES], shown), STILL_UP, GONE)).toEqual({ is: 'leftOver' });
    expect(listens(shown, shown, STILL_UP, STILL_UP)).toEqual({ is: 'up', top: 500, shown: 'before' });
  });

  it('one known only from before is not taken', () => {
    expect(listens(begun, begun, STILL_UP, STILL_UP)).toEqual({ is: 'leftOver' });
  });
});
