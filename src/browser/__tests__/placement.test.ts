import { cardPlacement, CARD } from '../placement';

describe('cardPlacement', () => {
  it('is a full-width sheet-like card on a phone, docked or not', () => {
    expect(cardPlacement({ width: 412, height: 915 }, false, 0)).toEqual({ kind: 'sheet' });
    expect(cardPlacement({ width: 599, height: 915 }, true, 0)).toEqual({ kind: 'sheet' });
  });

  it('floats at the desktop’s size on a wide window, held inside it', () => {
    expect(cardPlacement({ width: 1194, height: 834 }, false, 260)).toEqual({ kind: 'floating', width: CARD.width, height: CARD.height });
    // A short window: the card keeps its minimum height.
    expect(cardPlacement({ width: 600, height: 300 }, false, 240)).toEqual({ kind: 'floating', width: CARD.width, height: CARD.minHeight });
    expect(cardPlacement({ width: 700, height: 460 }, false, 240)).toEqual({ kind: 'floating', width: CARD.width, height: 460 - 88 - 32 });
  });

  it('docks in the right column at the desktop’s width, yielding so the conversation keeps its minimum', () => {
    expect(cardPlacement({ width: 1366, height: 1024 }, true, 260)).toEqual({ kind: 'docked', width: 480 });
    // 900 − 260 − 360 = 280: not even the card's minimum, so it floats.
    expect(cardPlacement({ width: 900, height: 800 }, true, 260)).toMatchObject({ kind: 'floating' });
    expect(cardPlacement({ width: 1100, height: 800 }, true, 260)).toEqual({ kind: 'docked', width: 480 });
    expect(cardPlacement({ width: 1000, height: 800 }, true, 260)).toEqual({ kind: 'docked', width: 380 });
  });
});
