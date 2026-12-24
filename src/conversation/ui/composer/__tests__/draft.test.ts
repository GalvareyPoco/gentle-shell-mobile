import { dictated, draftOf, edited, inserted, selected, type DraftState } from '../draft';

const at = (text: string, start: number, end = start): DraftState => selected(draftOf(text), { start, end });

describe('a new draft', () => {
  it('has its cursor at the end of its text', () => {
    expect(draftOf('Hello')).toEqual({ text: 'Hello', selection: { start: 5, end: 5 } });
  });
});

describe('typing', () => {
  it('changes the text and leaves the cursor as it was', () => {
    expect(edited(at('Hello world', 5), 'Hello world!')).toEqual({ text: 'Hello world!', selection: { start: 5, end: 5 } });
  });
});

describe('dictated words', () => {
  it('go in at the cursor, spaced from the words around them, the caret after them', () => {
    const out = dictated(at('Hello world', 5), 'big');
    expect(out).toEqual({ state: { text: 'Hello big world', selection: { start: 9, end: 9 } }, caret: 9 });
  });

  it('go at the end when the cursor never moved', () => {
    expect(dictated(draftOf('Hello'), 'world').state.text).toBe('Hello world');
  });

  it('push the text after the cursor away with a space, the caret before it', () => {
    const out = dictated(at('Hello world', 0), 'Oh');
    expect(out.state.text).toBe('Oh Hello world');
    expect(out.caret).toBe(2);
  });

  it('replace a selection', () => {
    expect(dictated(at('Hello there world', 6, 11), 'big').state.text).toBe('Hello big world');
  });

  it('get no space at the start, after a space or before one', () => {
    expect(dictated(at('', 0), 'hi').state.text).toBe('hi');
    expect(dictated(at('a ', 2), 'hi').state.text).toBe('a hi');
    expect(dictated(at('a\n', 2), 'hi').state.text).toBe('a\nhi');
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
});
