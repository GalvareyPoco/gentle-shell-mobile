import { dictateDone, dictateDrop, dictateLive, draftOf, edited, inserted, keepDictated, selected, type DraftState } from '../draft';

const at = (text: string, start: number, end = start): DraftState => selected(draftOf(text), { start, end });

describe('a new draft', () => {
  it('has its cursor at the end of its text and no region', () => {
    expect(draftOf('Hello')).toEqual({ text: 'Hello', selection: { start: 5, end: 5 }, provisional: null });
  });

  it('takes dictation at the end when the cursor never moved', () => {
    expect(dictateLive(draftOf('Hello'), 'world').state.text).toBe('Hello world');
  });
});

describe('typing', () => {
  it('changes the text and leaves the cursor and the region as they were', () => {
    const live = dictateLive(at('Hello world', 5), 'big').state;
    const typed = edited(live, 'Hello big world!');
    expect(typed).toEqual({ ...live, text: 'Hello big world!' });
  });

  it('moving the cursor sends the next dictation there', () => {
    const moved = selected(draftOf('Hello world'), { start: 0, end: 0 });
    expect(dictateLive(moved, 'Oh').state.text).toBe('Oh Hello world');
  });
});

describe('a live partial', () => {
  it('goes in at the cursor, spaced from the words around it, the caret after it', () => {
    const out = dictateLive(at('Hello world', 5), 'big');
    expect(out.state.text).toBe('Hello big world');
    expect(out.caret).toBe(9);
    expect(out.state.selection).toEqual({ start: 9, end: 9 });
    expect(out.state.provisional).toEqual({ start: 5, text: ' big' });
  });

  it('replaces a selection', () => {
    expect(dictateLive(at('Hello there world', 6, 11), 'big').state.text).toBe('Hello big world');
  });

  it('adds no space at the start, after a space or before one', () => {
    expect(dictateLive(at('', 0), 'hi').state.text).toBe('hi');
    expect(dictateLive(at('a ', 2), 'hi').state.text).toBe('a hi');
    expect(dictateLive(at('a\n', 2), 'hi').state.text).toBe('a\nhi');
  });

  it('replaces exactly its own region the next time, wherever the cursor went', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const next = dictateLive(selected(first, { start: 0, end: 0 }), 'big blue');
    expect(next.state.text).toBe('Hello big blue world');
    expect(next.state.provisional).toEqual({ start: 5, text: ' big blue' });
    expect(next.caret).toBe(14);
  });

  it('leaves a region the person edited as it is and goes in at the cursor instead', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const typed = selected(edited(first, 'Hello bag world'), { start: 15, end: 15 });
    expect(dictateLive(typed, 'more').state.text).toBe('Hello bag world more');
  });

  it('blank, writes nothing and owns no region', () => {
    const out = dictateLive(at('Hello', 5), '   ');
    expect(out.state.text).toBe('Hello');
    expect(out.state.provisional).toBeNull();
  });
});

describe('the final text', () => {
  it('commits over the region, the caret after its words, the region gone', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const out = dictateDone(selected(first, { start: 0, end: 0 }), 'big blue');
    expect(out.state.text).toBe('Hello big blue world');
    expect(out.caret).toBe(14);
    expect(out.state.provisional).toBeNull();
  });

  it('goes in at the cursor without a region', () => {
    expect(dictateDone(at('Hi', 2), 'there').state.text).toBe('Hi there');
  });

  it('empty, removes the region', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const out = dictateDone(first, '  ');
    expect(out.state.text).toBe('Hello world');
    expect(out.caret).toBe(5);
  });
});

describe('a cancel', () => {
  it('removes the region and nothing else, the caret where it began', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const out = dictateDrop(first);
    expect(out.state.text).toBe('Hello world');
    expect(out.caret).toBe(5);
    expect(out.state.provisional).toBeNull();
  });

  it('leaves an edited region as it is and the caret where it is', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const typed = selected(edited(first, 'Hello bag world'), { start: 3, end: 3 });
    const out = dictateDrop(typed);
    expect(out.state.text).toBe('Hello bag world');
    expect(out.caret).toBeNull();
    expect(out.state.selection).toEqual({ start: 3, end: 3 });
    expect(out.state.provisional).toBeNull();
  });
});

describe('keeping what dictation wrote (a send)', () => {
  it('leaves the text and lets the next dictation go in at the cursor, not over it', () => {
    const first = dictateLive(at('Hello world', 5), 'big').state;
    const kept = keepDictated(first);
    expect(kept.text).toBe('Hello big world');
    expect(kept.provisional).toBeNull();
    expect(dictateLive(kept, 'more').state.text).toBe('Hello big more world');
  });
});

describe('inserting a text (a surface\'s Ask about this, events.rs 933 `state.insert`)', () => {
  it('goes in at the cursor exactly as given, the caret after it', () => {
    const out = inserted(at('Hi there', 3), 'About x: ');
    expect(out.state.text).toBe('Hi About x: there');
    expect(out.state.selection).toEqual({ start: 12, end: 12 });
    expect(out.caret).toBe(12);
  });

  it('replaces a selection', () => {
    expect(inserted(at('Hi there', 3, 8), 'About x: ').state.text).toBe('Hi About x: ');
  });

  it('goes at the end of a new draft', () => {
    expect(inserted(draftOf('Look: '), 'About x: ').state.text).toBe('Look: About x: ');
  });

  it('keeps a dictation region before it, its start unchanged', () => {
    const live = dictateLive(at('Hello', 5), 'big').state;
    const out = inserted(selected(live, { start: 0, end: 0 }), 'Q ').state;
    expect(out.text).toBe('Q Hello big');
    expect(out.provisional).toEqual({ start: 7, text: ' big' });
  });
});
