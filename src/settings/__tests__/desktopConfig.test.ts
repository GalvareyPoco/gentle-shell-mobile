import { RelayRequestError } from '../../relay/client';
import { desktopAnswer, DesktopMethodRefused, DesktopRequestError } from '../../relay/desktop';
import { LinkDownError, LinkNotLiveError, WriteCancelledError } from '../../controls/desktopLink';
import { ConfigNotSentError, MAX_DESKTOP_REQUEST_BYTES, parseConfigState, StoreWriter, storeProblem, writeConfig, writeOutcome, type ConfigState, type WritableStore } from '../desktopConfig';


type Rec = Record<string, unknown>;

function answered(valueText: string | null, status = 'ok'): unknown {
  const state = {
    store: 'profiles',
    scope: 'global',
    readOnly: false,
    status,
    revision: 'sha256:1',
    layers: [{ source: 'global', status }],
    writeTargets: [{ target: 'global', status, writeRevision: 'w1' }],
  };
  let line = JSON.stringify({ schema: 'gentle-shell.desktop-rpc/v1', type: 'response', requestId: 'r1', ok: true, data: { ...state, value: '@@VALUE@@' } });
  line = valueText === null ? line.replace(',"value":"@@VALUE@@"', '') : line.replace('"@@VALUE@@"', valueText);
  const answer = desktopAnswer({ type: 'extension_ui_request', method: 'setWidget', widgetKey: 'gentle-desktop-rpc', widgetLines: [line] });
  if (!answer || !answer.ok) throw new Error('no answer');
  return answer.data;
}

const DOC = '{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{"balanced":{}}';

describe('a read: can its value be written back as it was read?', () => {
  it('yes for a plain document', () => {
    expect(parseConfigState(answered(`${DOC}}`), 'profiles').roundTrip).toEqual([]);
  });

  it.each([
    ['12345678901234567890', 'the number 12345678901234567890 at big'],
    ['0.10000000000000000001', 'the number 0.10000000000000000001 at big'],
    ['1e400', 'the number 1e400 at big'],
  ])('not with %s in it', (raw, problem) => {
    expect(parseConfigState(answered(`${DOC},"big":${raw}}`), 'profiles').roundTrip).toEqual([problem]);
  });

  it('not with integer-like profile names among the others', () => {
    const state = parseConfigState(answered('{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{"balanced":{},"10":{},"9":{},"2":{}}}'), 'profiles');
    expect(state.roundTrip).toEqual(['the key "10" at profiles', 'the key "9" at profiles', 'the key "2" at profiles']);
  });

  it('unknown (null) when the answer’s text is not at hand', () => {
    const data = JSON.parse(JSON.stringify(answered(`${DOC}}`))) as Rec;
    expect(parseConfigState(data, 'profiles').roundTrip).toBeNull();
  });
});

describe('storeProblem: a store read that is neither ok nor missing', () => {
  it('names an invalid store and an invalid write target; ok and missing are fine', () => {
    expect(storeProblem(parseConfigState(answered(null, 'invalid'), 'profiles'))).toBe('invalid');
    expect(storeProblem(parseConfigState(answered(null, 'missing'), 'profiles'))).toBeNull();
    expect(storeProblem(parseConfigState(answered(`${DOC}}`), 'profiles'))).toBeNull();
  });
});

function port(answer: () => unknown = () => ({})) {
  const request = jest.fn(async () => answer());
  const configWrite = jest.fn(async () => answer());
  return { request, configWrite };
}

describe('writeConfig and the Desktop channel’s 64 KiB request limit (desktop_rpc.rs MAX_REQUEST_BYTES)', () => {
  const state = () => parseConfigState(answered(`${DOC}}`), 'profiles');

  it('refuses a request over the limit before sending anything', async () => {
    const p = port();
    const s = state();
    const writer = new StoreWriter(p, () => s);
    const big = { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: { balanced: { notes: 'x'.repeat(MAX_DESKTOP_REQUEST_BYTES) } } };
    const sent = await writer.write('profiles', big, { kind: 'replace' });
    expect(sent).toEqual({ ok: false, kind: 'refused', why: expect.stringMatching(/at most 65536 bytes/) });
    expect(p.configWrite).not.toHaveBeenCalled();
    expect(MAX_DESKTOP_REQUEST_BYTES).toBe(65536);
  });

  it('counts bytes, not characters', async () => {
    const p = port();
    const s = state();
    const writer = new StoreWriter(p, () => s);
    const doc = { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: {}, note: '😀'.repeat(17000) };
    const sent = await writer.write('profiles', doc, { kind: 'replace' });
    expect(sent).toMatchObject({ ok: false, kind: 'refused' });
    expect(p.configWrite).not.toHaveBeenCalled();
  });
});

describe('the write choke point: only a token the guard mints from the current store state can build a set_config (B1)', () => {
  it('writeConfig can’t be called without a token (type-level), and refuses a token the guard did not mint (runtime)', async () => {
    const p = port();
    const data = { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: {} };
    // @ts-expect-error a store name and a revision are not a writable-store token.
    await expect(writeConfig(p, 'profiles', data, 'w1')).rejects.toBeInstanceOf(ConfigNotSentError);
    // @ts-expect-error an object literal can't be a token: its brand can't be named outside the guard.
    await expect(writeConfig(p, { store: 'profiles', target: 'global', revision: 'w1' }, data)).rejects.toThrow(/not minted by the write guard/);
    const forged = { store: 'profiles', target: 'global', revision: 'w1' } as unknown as WritableStore;
    await expect(writeConfig(p, forged, data)).rejects.toBeInstanceOf(ConfigNotSentError);
    expect(p.configWrite).not.toHaveBeenCalled();
    expect(p.request).not.toHaveBeenCalled();
  });

  const states = {
    ok: () => parseConfigState(answered(`${DOC}}`), 'profiles'),
    unsafeNumber: () => parseConfigState(answered(`${DOC},"teamNotes":{"id":12345678901234567890}}`), 'profiles'),
    noText: () => parseConfigState(JSON.parse(JSON.stringify(answered(`${DOC}}`))) as Rec, 'profiles'),
    missing: () => parseConfigState(answered(null, 'missing'), 'profiles'),
    invalid: () => parseConfigState(answered(null, 'invalid'), 'profiles'),
  } satisfies Record<string, () => ConfigState>;
  const data = { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: {} };

  it.each([
    ['a number the phone can’t carry back', states.unsafeNumber, 'replace', /12345678901234567890 at teamNotes\.id in the profiles store would not come back as read/],
    ['the text Gentle Shell sent missing', states.noText, 'replace', /could not be checked/],
    ['a missing store (not the explicit seed)', states.missing, 'replace', /has no profiles store/],
    ['an invalid store', states.invalid, 'replace', /reports the profiles store as invalid/],
    ['an invalid store, even for a seed', states.invalid, 'seed', /reports the profiles store as invalid/],
    ['a seed of a store that exists', states.ok, 'seed', /already exists/],
  ] as const)('refuses, sending nothing: %s', async (_what, make, kind, why) => {
    const p = port();
    const s = make();
    const writer = new StoreWriter(p, () => s);
    expect(writer.why('profiles', 'global', kind)).toMatch(why);
    const sent = await writer.write('profiles', data, { kind });
    expect(sent).toEqual({ ok: false, kind: 'blocked', why: expect.stringMatching(why) });
    expect(p.configWrite).not.toHaveBeenCalled();
  });

  it('refuses while a write is in flight, while the outcome of the last is unknown, and while the store is being read again', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const s = states.ok();
    const p = { request: jest.fn(() => new Promise((resolve) => (answer = resolve))), configWrite: jest.fn(() => new Promise(() => undefined)) };
    const writer = new StoreWriter(p, () => s);
    void writer.write('profiles', data, { kind: 'replace' });
    expect(await writer.write('profiles', data, { kind: 'replace' })).toEqual({ ok: false, kind: 'locked', why: '' });
    expect(p.configWrite).toHaveBeenCalledTimes(1);

    const p2 = { request: jest.fn(() => new Promise((resolve) => (answer = resolve))), configWrite: jest.fn(async () => ({})) };
    const writer2 = new StoreWriter(p2, () => s);
    writer2.markStale(['profiles']);
    expect((await writer2.write('profiles', data, { kind: 'replace' })) as unknown).toMatchObject({ ok: false, kind: 'blocked', why: expect.stringMatching(/outcome of the last change is unknown/) });
    writer2.markStale(null);
    const reading = writer2.read('profiles', () => undefined);
    expect((await writer2.write('profiles', data, { kind: 'replace' })) as unknown).toMatchObject({ ok: false, kind: 'blocked', why: expect.stringMatching(/being read again/) });
    answer({});
    await reading.catch(() => undefined);
    expect(p2.configWrite).not.toHaveBeenCalled();
  });

  it('a field write (pins, persona) goes to a missing store; a seed goes only to a missing one', async () => {
    const s = states.missing();
    const p = port(() => {
      throw new Error('unreadable');
    });
    const writer = new StoreWriter(p, () => s);
    expect(writer.why('profiles', 'global', 'seed')).toBeNull();
    expect(writer.why('profiles', 'global', 'field')).toBeNull();
    const sent = await writer.write('profiles', data, { kind: 'seed' });
    expect(p.configWrite).toHaveBeenCalledTimes(1);
    expect(sent).toMatchObject({ ok: false, kind: 'unknown' });
  });

  it('a link that is not live within the limit: "not sent", certain, the lock released', async () => {
    const s = states.ok();
    const p = { request: jest.fn(), configWrite: jest.fn(async () => Promise.reject(new LinkNotLiveError(5000))) };
    const writer = new StoreWriter(p, () => s);
    const sent = await writer.write('profiles', data, { kind: 'replace' });
    expect(sent).toEqual({ ok: false, kind: 'unreachable', why: expect.stringMatching(/not reachable/) });
    expect(writer.locked).toBe(false);
    expect(writer.stale).toBeNull();
  });
});

describe('an operation, from begin() to its end()', () => {
  const data = { kind: 'gentle-pi.agent_model_profiles', version: 1, profiles: {} };
  const setup = () => {
    const p = { request: jest.fn(), configWrite: jest.fn(async () => Promise.reject(new LinkNotLiveError(5000))) };
    const s = parseConfigState(answered(`${DOC}}`), 'profiles');
    return { p, writer: new StoreWriter(p, () => s) };
  };

  it('writes as many times as it needs, and leaves the lock to the next one at its end', async () => {
    const { p, writer } = setup();
    const operation = writer.begin()!;
    await operation.write('profiles', data, { kind: 'replace' });
    await operation.write('profiles', data, { kind: 'replace' });
    expect(p.configWrite).toHaveBeenCalledTimes(2);
    expect(writer.begin()).toBeNull();
    operation.end();
    expect(writer.begin()).not.toBeNull();
  });

  it('ended twice, doesn’t free the lock of the one that came after it', async () => {
    const { p, writer } = setup();
    const first = writer.begin()!;
    first.end();
    const second = writer.begin()!;
    first.end();
    expect(writer.locked).toBe(true);
    expect(writer.begin()).toBeNull();
    expect(await writer.write('profiles', data, { kind: 'replace' })).toEqual({ ok: false, kind: 'locked', why: '' });
    second.end();
    expect(writer.locked).toBe(false);
    expect(p.configWrite).not.toHaveBeenCalled();
  });

  it.each([
    ['with nobody writing', false],
    ['while another one is under way', true],
  ])('writes nothing once ended, %s', async (_when, another) => {
    const { p, writer } = setup();
    const ended = writer.begin()!;
    ended.end();
    if (another) writer.begin();
    expect(await ended.write('profiles', data, { kind: 'replace' })).toEqual({ ok: false, kind: 'blocked', why: expect.stringMatching(/already used\)\. Nothing was sent/) });
    expect(p.configWrite).not.toHaveBeenCalled();
    expect(writer.locked).toBe(another);
  });
});

describe('writeOutcome: a failed write either surely wrote nothing or its outcome is unknown', () => {
  it.each([
    ['a refusal from Gentle Shell', new DesktopRequestError('disk full', 'write_failed'), 'refused'],
    ['the relay refusing the message', new RelayRequestError('not attached', 'host'), 'refused'],
    ['not connected (never sent)', new RelayRequestError('not connected', 'not-connected'), 'refused'],
    ['a link already down (never sent)', new LinkDownError('stopped'), 'refused'],
    ['a link not live within the limit (never sent)', new LinkNotLiveError(5000), 'refused'],
    ['refused before sending', new ConfigNotSentError('too big'), 'refused'],
    ['a method the barrier refused (never sent)', new DesktopMethodRefused('set_config'), 'refused'],
    ['a wait cancelled by its screen (never sent)', new WriteCancelledError(), 'refused'],
    ['a timeout', new RelayRequestError('set_config timed out after 10000 ms', 'timeout'), 'unknown'],
    ['a detach or a stopped conversation', new RelayRequestError('the conversation was detached', 'closed'), 'unknown'],
    ['an answer that did not parse', new Error('writeRevision must be non-empty text'), 'unknown'],
  ])('%s: %s', (_what, error, outcome) => {
    expect(writeOutcome(error)).toBe(outcome);
  });
});
