import { details, parseCtl } from '../envelope';

describe('parseCtl', () => {
  it('reads a running snapshot: only the guaranteed fields', () => {
    const out = '{"ok": true, "running": true, "playing": true, "volume": 80, "name": "Cafe Rain", "genre": "jazz", "mood": "rainy cafe", "key": "C", "bpm": 90}';
    expect(parseCtl(out)).toEqual({
      kind: 'running',
      state: { playing: true, volume: 80, name: 'Cafe Rain', genre: 'jazz', mood: 'rainy cafe' },
    });
  });

  it('reads a paused snapshot and degrades missing fields to empty', () => {
    expect(parseCtl('{"ok": true, "running": true}')).toEqual({
      kind: 'running',
      state: { playing: false, volume: 0, name: '', genre: '', mood: '' },
    });
  });

  it('keeps the volume a whole percent from 0 to 100', () => {
    const at = (volume: unknown) => {
      const read = parseCtl(JSON.stringify({ ok: true, running: true, volume }));
      return read.kind === 'running' ? read.state.volume : null;
    };
    expect(at(55.4)).toBe(55);
    expect(at(140)).toBe(100);
    expect(at(-3)).toBe(0);
    expect(at('80')).toBe(0);
  });

  it('takes running false as nothing playing (status without a player, stop)', () => {
    expect(parseCtl('{"ok": true, "running": false}')).toEqual({ kind: 'stopped' });
    expect(parseCtl('{"ok": true}')).toEqual({ kind: 'stopped' });
  });

  it('reports structured errors by code, with their message', () => {
    expect(parseCtl('{"ok": false, "error": {"code": "nothing_playing", "message": "nothing is playing"}}')).toEqual({
      kind: 'error',
      code: 'nothing_playing',
      message: 'nothing is playing',
    });
    expect(parseCtl('{"ok": false, "error": {"code": "invalid_request", "message": "volume must be a whole number from 0 to 100"}}')).toEqual({
      kind: 'error',
      code: 'invalid_request',
      message: 'volume must be a whole number from 0 to 100',
    });
    expect(parseCtl('{"ok": false, "error": {"code": "unavailable", "message": "the player is unavailable"}}')).toEqual({
      kind: 'error',
      code: 'unavailable',
      message: 'the player is unavailable',
    });
    // An unknown code is the player being unable to do it; a missing message gets the desktop's words.
    expect(parseCtl('{"ok": false, "error": {"code": "weird"}}')).toEqual({
      kind: 'error',
      code: 'unavailable',
      message: 'gentle-stream refused the request',
    });
  });

  it('reads the last JSON line of the output', () => {
    expect(parseCtl('starting…\n{"ok": true, "running": false}\n')).toEqual({ kind: 'stopped' });
  });

  it('calls anything else malformed', () => {
    expect(parseCtl('')).toEqual({ kind: 'malformed' });
    expect(parseCtl('Traceback (most recent call last): …')).toEqual({ kind: 'malformed' });
    expect(parseCtl('{"no": "ok"}')).toEqual({ kind: 'malformed' });
    expect(parseCtl('[1, 2]')).toEqual({ kind: 'malformed' });
  });
});

describe('details', () => {
  it('is the genre, then the mood in quotes (view.rs render_header)', () => {
    expect(details({ playing: true, volume: 80, name: 'Cafe Rain', genre: 'jazz', mood: 'rainy cafe' })).toBe('jazz · \u201crainy cafe\u201d');
    expect(details({ playing: true, volume: 80, name: 'Lo-fi', genre: 'lofi', mood: '' })).toBe('lofi');
  });
});
