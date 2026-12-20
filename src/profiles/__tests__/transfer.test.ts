import { FakeDesktop } from '../../relay/fakeControls';
import { followedFallbacks, profileNames, renameProfile } from '../document';
import { exportText, importProfile, IMPORT_MAX_BYTES, parseProfileExport, PROFILE_EXPORT_FILE } from '../transfer';
import { writeProblem, type ConfigState } from '../../settings/desktopConfig';
import { valueSafety } from '../../settings/jsonSafety';

type Rec = Record<string, unknown>;
const read = (): Rec => JSON.parse(JSON.stringify(new FakeDesktop().profiles)) as Rec;

const NOT_EXPORT = 'The pasted text is not a profile export (gentle-pi.agent_model_profile).';

describe('renameProfile (store.rs rename_profile)', () => {
  it('renames the key in place; the workflow follows; everything else is the document as read', () => {
    const doc = read();
    const before = JSON.stringify(doc);
    const next = renameProfile(doc, 'deep', 'deeper');
    expect(JSON.stringify(next)).toBe(before.replace('"deep":{', '"deeper":{').replace('"workflow":{"deep":', '"workflow":{"deeper":'));
    expect(profileNames(next)).toEqual(['balanced', 'deeper', 'fast']);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('the default follows the rename', () => {
    const next = renameProfile(read(), 'balanced', 'main');
    expect(next.active).toBe('main');
    expect(profileNames(next)).toEqual(['main', 'deep', 'fast']);
  });

  // Reads an empty map as no entries and `serialize_profiles` writes no `workflow` key for none: a
  // rename leaves no empty `workflow` object behind.
  it('an empty workflow object is not written back', () => {
    const doc = read();
    doc.workflow = {};
    const before = JSON.stringify(doc);
    const next = renameProfile(doc, 'deep', 'deeper');
    expect(JSON.stringify(next)).toBe(before.replace('"deep":{', '"deeper":{').replace(',"workflow":{}', ''));
    expect('workflow' in next).toBe(false);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('a workflow left empty by the rename (its only entry stale under the new name) is not written back', () => {
    const doc = read();
    doc.workflow = { night: { orchestratorMode: 'full-delegation' } };
    const next = renameProfile(doc, 'fast', 'night');
    expect('workflow' in next).toBe(false);
    expect(profileNames(next)).toEqual(['balanced', 'deep', 'night']);
    expect(JSON.stringify(next)).toBe(JSON.stringify(doc).replace('"fast":{', '"night":{').replace(',"workflow":{"night":{"orchestratorMode":"full-delegation"}}', ''));
  });

  it('a stale workflow entry under the new name is not inherited (the desktop drops it on read)', () => {
    const doc = read();
    (doc.workflow as Rec).night = { orchestratorMode: 'full-delegation' };
    const next = renameProfile(doc, 'fast', 'night');
    expect(next.workflow).toEqual({ deep: { orchestratorMode: 'full-delegation' } });
    const kept = renameProfile(doc, 'deep', 'night');
    expect(kept.workflow).toEqual({ night: { orchestratorMode: 'full-delegation' } });
  });

  it('refuses with the desktop’s words, changing nothing', () => {
    const doc = read();
    const before = JSON.stringify(doc);
    expect(() => renameProfile(doc, 'deep', '  ')).toThrow('Profile "deep" unchanged: no new name entered.');
    expect(() => renameProfile(doc, 'deep', 'fast')).toThrow('Profile already exists: fast.');
    expect(() => renameProfile(doc, 'deep', 'deep')).toThrow('Profile already exists: deep.');
    expect(() => renameProfile(doc, 'deep', '-x')).toThrow('Invalid profile name: "-x". Use 1-64 characters (letters, numbers, \'.\', \'_\', \'-\') starting with a letter or number.');
    expect(() => renameProfile(doc, 'deep', 'prototype')).toThrow(/Invalid profile name/);
    expect(() => renameProfile(doc, 'deep', 'x'.repeat(65))).toThrow(/Invalid profile name/);
    expect(() => renameProfile(doc, 'gone', 'x')).toThrow('Profile does not exist: gone.');
    expect(() => renameProfile(doc, 'deep', '42')).toThrow(/made only of digits/);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('trims the new name, as the desktop’s field does', () => {
    expect(profileNames(renameProfile(read(), 'deep', ' deeper '))).toEqual(['balanced', 'deeper', 'fast']);
  });
});

describe('followedFallbacks with a new name (files.rs followed_fallbacks)', () => {
  const fallbacks = (): Rec => ({ kind: 'gentle-pi.profile_model_fallbacks', version: 1, profiles: { a: { orchestrator: ['x/1'] }, fast: { scout: ['x/2'] }, z: {} }, note: 'kept' });

  it('moves the chains to the new name, last, keeping the rest as read', () => {
    expect(JSON.stringify(followedFallbacks(fallbacks(), 'fast', 'quick'))).toBe('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"a":{"orchestrator":["x/1"]},"z":{},"quick":{"scout":["x/2"]}},"note":"kept"}');
  });

  it('null when the old name has no chains', () => {
    expect(followedFallbacks(fallbacks(), 'deep', 'deeper')).toBeNull();
  });

  it('a new name that already has chains takes the old name’s chains in its own place (serde_json insert on an existing key)', () => {
    expect(JSON.stringify(followedFallbacks(fallbacks(), 'fast', 'a'))).toBe('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"a":{"scout":["x/2"]},"z":{}},"note":"kept"}');
  });

  it('the old name without chains and stale chains under the new name: nothing to write, the stale chains stay', () => {
    const doc = fallbacks();
    const before = JSON.stringify(doc);
    expect(followedFallbacks(doc, 'deep', 'a')).toBeNull();
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe('exportText (store.rs serialize_profile_export)', () => {
  it('writes kind, version, name and the routing as the desktop reads it, pretty, with a final newline; nothing else', () => {
    expect(exportText(read(), 'balanced')).toBe(
      '{\n' +
        '  "kind": "gentle-pi.agent_model_profile",\n' +
        '  "version": 1,\n' +
        '  "name": "balanced",\n' +
        '  "config": {\n' +
        '    "orchestrator": {\n' +
        '      "model": "claude-sonnet-4-5",\n' +
        '      "thinking": "medium"\n' +
        '    },\n' +
        '    "scout": {\n' +
        '      "model": "claude-haiku-4-5"\n' +
        '    },\n' +
        '    "future-agent": {\n' +
        '      "model": "openai/gpt-5",\n' +
        '      "thinking": "high"\n' +
        '    }\n' +
        '  }\n' +
        '}\n',
    );
  });

  it('leaves out the workflow, the other profiles and every other key of the store', () => {
    const text = exportText(read(), 'deep');
    expect(JSON.parse(text)).toEqual({ kind: 'gentle-pi.agent_model_profile', version: 1, name: 'deep', config: { orchestrator: { model: 'claude-opus-4-1', thinking: 'high' } } });
    expect(text).not.toMatch(/workflow|teamNotes|orchestratorMode|active/);
  });

  it('normalizes as the desktop reads: legacy strings, effort, invalid entries and unknown fields', () => {
    const doc = read();
    (doc.profiles as Rec).odd = { scout: 'a/b', coder: { effort: 'low', tier: 'turbo' }, 'bad name': { model: 'x/y' }, broken: { thinking: 'ultra' }, inherit: {} };
    expect(JSON.parse(exportText(doc, 'odd')).config).toEqual({ scout: { model: 'a/b' }, coder: { thinking: 'low' }, inherit: {} });
    expect(exportText(doc, 'fast')).toContain('"config": {\n    "orchestrator": {\n      "model": "claude-haiku-4-5",\n      "thinking": "low",\n      "tier": "fast"\n    }\n  }');
  });

  it('an empty profile exports an empty config; an invalid name is refused', () => {
    const doc = read();
    (doc.profiles as Rec).empty = {};
    expect(exportText(doc, 'empty')).toBe('{\n  "kind": "gentle-pi.agent_model_profile",\n  "version": 1,\n  "name": "empty",\n  "config": {}\n}\n');
    (doc.profiles as Rec)['-bad'] = {};
    expect(() => exportText(doc, '-bad')).toThrow(/Invalid profile name: "-bad"/);
    expect(PROFILE_EXPORT_FILE).toBe('profiles.export.json');
  });
});

describe('parseProfileExport (store.rs parse_profile_export) and the app’s jsonSafety', () => {
  const SHELL = '{"kind":"gentle-pi.agent_model_profile","version":1,"name":"team","config":{"orchestrator":{"model":"a/b"},"bad name!":{"model":"x/y"},"broken":{"thinking":"ultra"}}}';

  it('reads what the desktop writes, naming the entries it leaves out', () => {
    expect(parseProfileExport(SHELL)).toEqual({ name: 'team', config: { orchestrator: { model: 'a/b' } }, dropped: ['bad name!', 'broken'] });
    const round = parseProfileExport(exportText(read(), 'balanced'));
    expect(round).toEqual({ name: 'balanced', config: JSON.parse(exportText(read(), 'balanced')).config, dropped: [] });
  });

  it.each([
    ['not JSON', 'not json'],
    ['a profiles.json', '{"kind":"gentle-pi.agent_model_profiles","version":1}'],
    ['another version', SHELL.replace('"version":1', '"version":2')],
    ['version 1.0 (not the integer 1)', SHELL.replace('"version":1', '"version":1.0')],
    ['version "1"', SHELL.replace('"version":1', '"version":"1"')],
    ['a bad name', SHELL.replace('"team"', '"-x"')],
    ['a name that is not text', SHELL.replace('"team"', '7')],
    ['no config', '{"kind":"gentle-pi.agent_model_profile","version":1,"name":"a"}'],
    ['a config that is not an object', '{"kind":"gentle-pi.agent_model_profile","version":1,"name":"a","config":["x"]}'],
    ['an array', '[1]'],
    ['empty', '   '],
  ])('%s: not a profile export', (_what, text) => {
    expect(() => parseProfileExport(text)).toThrow(NOT_EXPORT);
  });

  it.each([
    ['an integer above 2^53', SHELL.replace('}}}', '}},"id":12345678901234567890}'), 'the number 12345678901234567890 at id'],
    ['an agent named with digits', SHELL.replace('"orchestrator"', '"10"'), 'the key "10" at config'],
    ['a key written twice', SHELL.replace('"name":"team"', '"name":"team","name":"other"'), 'the key "name" appears twice at the top'],
    ['__proto__', SHELL.replace('"orchestrator"', '"__proto__"'), 'the key "__proto__" at config'],
  ])('%s: refused with the reason, as the app refuses such a store', (_what, text, problem) => {
    expect(() => parseProfileExport(text)).toThrow(`Profile not imported: ${problem} would not come back as read through this app. Import it on the desktop or with /gentle:profiles import.`);
  });

  // The limit is a byte budget: the pasted text is measured in UTF-8 bytes, as a request carries
  // it, not in JavaScript's UTF-16 units.
  const tooLarge = (bytes: number) => `Profile not imported: the pasted text is ${bytes} bytes as UTF-8, more than the ${IMPORT_MAX_BYTES} bytes Import takes (the most a request to Gentle Shell can carry).`;
  const utf8 = (text: string) => new TextEncoder().encode(text).length;
  /** SHELL with a `note` of `ch` repeated, padded with spaces to exactly `bytes` UTF-8 bytes. */
  const sized = (ch: string, bytes: number) => {
    const open = SHELL.replace(/}$/, ',"note":"');
    const room = bytes - utf8(open) - utf8('"}');
    const n = Math.floor(room / utf8(ch));
    const text = `${open}${ch.repeat(n)}"}${' '.repeat(room - n * utf8(ch))}`;
    expect(utf8(text)).toBe(bytes);
    return text;
  };

  it.each([
    ['ASCII', ' '],
    ['é (2 bytes, 1 unit)', 'é'],
    ['an emoji (4 bytes, 2 units)', '😀'],
  ])('%s: exactly the limit in bytes is read; one byte more is refused, never cut', (_what, ch) => {
    expect(parseProfileExport(sized(ch, IMPORT_MAX_BYTES)).name).toBe('team');
    const over = sized(ch, IMPORT_MAX_BYTES + 1);
    expect(() => parseProfileExport(over)).toThrow(tooLarge(IMPORT_MAX_BYTES + 1));
  });

  it('multi-byte text fewer UTF-16 units than the limit but more bytes is refused, with its byte count', () => {
    const accents = sized('é', IMPORT_MAX_BYTES + 2);
    const emoji = sized('😀', IMPORT_MAX_BYTES + 4);
    expect(accents.length).toBeLessThan(IMPORT_MAX_BYTES);
    expect(emoji.length).toBeLessThan(IMPORT_MAX_BYTES);
    expect(() => parseProfileExport(accents)).toThrow(tooLarge(IMPORT_MAX_BYTES + 2));
    expect(() => parseProfileExport(emoji)).toThrow(tooLarge(IMPORT_MAX_BYTES + 4));
  });

  it('the limit is the Desktop channel’s request budget in bytes', () => {
    expect(IMPORT_MAX_BYTES).toBe(64 * 1024);
  });
});

describe('importProfile (actions.rs add_import: update_profile or create_profile)', () => {
  it('a new name is added last with the routing imported', () => {
    const doc = read();
    const next = importProfile(doc, { name: 'night', config: { orchestrator: { model: 'a/b' } }, dropped: [] });
    expect(JSON.stringify(next)).toBe(JSON.stringify(doc).replace('"fast":{"orchestrator":{"model":"claude-haiku-4-5","thinking":"low","tier":"fast"}}', '"fast":{"orchestrator":{"model":"claude-haiku-4-5","thinking":"low","tier":"fast"}},"night":{"orchestrator":{"model":"a/b"}}'));
  });

  it('an existing name has its routing replaced in place; its workflow and the rest stay', () => {
    const doc = read();
    const next = importProfile(doc, { name: 'deep', config: { scout: { model: 'a/b' } }, dropped: [] });
    expect(profileNames(next)).toEqual(['balanced', 'deep', 'fast']);
    expect((next.profiles as Rec).deep).toEqual({ scout: { model: 'a/b' } });
    expect(next.workflow).toEqual({ deep: { orchestratorMode: 'full-delegation' } });
    expect(next.teamNotes).toEqual({ owner: 'platform', since: 3 });
  });

  it('a name made only of digits is refused (it would move to the front of the file)', () => {
    expect(() => importProfile(read(), { name: '42', config: {}, dropped: [] })).toThrow(/made only of digits/);
  });
});

// Hostile names, versions, sizes and texts.
const P = (s: string) => JSON.parse(s) as Rec;
const exp = (o: Rec) => JSON.stringify({ kind: 'gentle-pi.agent_model_profile', version: 1, name: 'imp', config: { orchestrator: { model: 'a/b' } }, ...o });

describe('renameProfile on any document and name', () => {
  const text =
    '{"zz":{"n":[1,{"é":"ü","big":1e21,"neg":-0.5}]},"workflow":{"mid":{"orchestratorMode":"full-delegation","extra":{"a":[1,2]}},"alpha":{"controlledEngineering":true}},"version":1,"profiles":{"zeta":{"orchestrator":{"model":"a/b","unk":{"x":null}}},"alpha":{},"mid":{"scout":"c/d","日本":1}},"active":"mid","kind":"gentle-pi.agent_model_profiles","tail":"é"}';

  it('only the rename changes, value-wise and in order', () => {
    const doc = P(text);
    const next = renameProfile(doc, 'mid', 'Mid.2_x');
    const expected = text.replace('"workflow":{"mid"', '"workflow":{"Mid.2_x"').replace('"alpha":{},"mid":', '"alpha":{},"Mid.2_x":').replace('"active":"mid"', '"active":"Mid.2_x"');
    expect(JSON.stringify(next)).toBe(JSON.stringify(JSON.parse(expected)));
    expect(Object.keys(next)).toEqual(Object.keys(doc));
    expect(profileNames(next)).toEqual(['zeta', 'alpha', 'Mid.2_x']);
  });

  it('a default that is another profile stays; inherited, long and leading-zero names are ordinary keys; the rest are refused', () => {
    const doc = P(text);
    expect(renameProfile(doc, 'alpha', 'b').active).toBe('mid');
    for (const n of ['toString', 'valueOf', 'hasOwnProperty', 'a'.repeat(64), '007', '4294967295']) {
      expect(Object.keys(renameProfile(doc, 'alpha', n).profiles as Rec)).toContain(n);
    }
    for (const n of ['constructor', 'prototype', '__proto__', 'é', 'a b', '-a', '.a', '', ' ', 'a'.repeat(65), '12', '4294967294', '0', 'zeta', 'mid']) {
      expect(() => renameProfile(doc, 'alpha', n)).toThrow();
    }
    expect(() => renameProfile(doc, 'alpha', 'alpha')).toThrow(/already exists/);
    expect(() => renameProfile(doc, 'nope', 'q')).toThrow();
    expect(({} as Rec).polluted).toBeUndefined();
  });

  it('an empty workflow object is not written back (store.rs serialize_profiles omits an empty workflow)', () => {
    const doc = P('{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{"a":{}},"workflow":{}}');
    expect(JSON.stringify(renameProfile(doc, 'a', 'b'))).toBe('{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{"b":{}}}');
  });

  it('a stale workflow entry under the new name is dropped; one under another name stays', () => {
    const doc = P('{"profiles":{"a":{},"b":{}},"workflow":{"x":{"orchestratorMode":"full-delegation"},"a":{"controlledEngineering":true}}}');
    const doc2 = P('{"profiles":{"a":{}},"workflow":{"c":{"orchestratorMode":"full-delegation"},"a":{"controlledEngineering":true}}}');
    expect(JSON.stringify(renameProfile(doc2, 'a', 'c'))).toBe('{"profiles":{"c":{}},"workflow":{"c":{"controlledEngineering":true}}}');
    expect(JSON.stringify(renameProfile(doc, 'b', 'c'))).toBe('{"profiles":{"a":{},"c":{}},"workflow":{"x":{"orchestratorMode":"full-delegation"},"a":{"controlledEngineering":true}}}');
  });

  it('fallbacks: moved last, an existing target overwritten in place, null when nothing needs writing', () => {
    const fb = P('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"a":{"o":["x/1"]},"q":{"o":["y/1"]},"z":{}},"o":1}');
    expect(JSON.stringify(followedFallbacks(fb, 'a', 'b'))).toBe('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"q":{"o":["y/1"]},"z":{},"b":{"o":["x/1"]}},"o":1}');
    expect(JSON.stringify(followedFallbacks(fb, 'a', 'q'))).toBe('{"kind":"gentle-pi.profile_model_fallbacks","version":1,"profiles":{"q":{"o":["x/1"]},"z":{}},"o":1}');
    expect(followedFallbacks(fb, 'nope', 'q')).toBeNull();
    expect(followedFallbacks({ ...fb, version: 2 }, 'a', 'q')).toBeNull();
    expect(followedFallbacks({ ...fb, kind: 'x' }, 'a', 'q')).toBeNull();
    expect(followedFallbacks({ ...fb, profiles: [] }, 'a', 'q')).toBeNull();
  });

  it('an unsafe store is refused for a replace write, naming what would not come back', () => {
    const big = '{"kind":"gentle-pi.agent_model_profiles","version":1,"profiles":{"a":{},"10":{}},"n":12345678901234567890}';
    const roundTrip = valueSafety(big)!;
    expect(roundTrip.length).toBeGreaterThan(1);
    const state = { status: 'ok', value: JSON.parse(big), roundTrip, revision: 'r', writeTargets: [{ target: 'global', status: 'ok', revision: 'r' }] } as unknown as ConfigState;
    expect(writeProblem(state, 'profiles', 'global', 'replace')).toBe(
      'Nothing was written: the key "10" at profiles; the number 12345678901234567890 at n in the profiles store would not come back as read through this app, so a write could alter it.',
    );
  });
});

describe('parseProfileExport and importProfile against hostile texts', () => {
  const bad = (t: string) => expect(() => parseProfileExport(t)).toThrow();

  it('only the integer version 1', () => {
    expect(parseProfileExport(exp({})).name).toBe('imp');
    for (const v of ['1.0', '1e0', '"1"', 'true', '2', '1.5', 'null', '10', '01', '-1', '1E0', '0.1e1']) bad(exp({}).replace('"version":1', `"version":${v}`));
    bad(exp({}).replace('"version":1,', ''));
    bad(exp({}).replace('"version":1', '"version":1,"version":1'));
    bad(exp({}).replace('"version":1', '"version":2,"version":1'));
    bad(exp({}).replace('"version":1', '"version":1.0000000000000001'));
    bad(exp({}).replace('"version":1', '"version":1e400'));
    bad(exp({}).replace('"version":1', '"version":NaN'));
    bad(exp({}).replace('"version":1', '"version":Infinity'));
  });

  it('names, config and kind', () => {
    for (const n of ['', '-x', 'a'.repeat(65), 'constructor', 'prototype', '__proto__', 'é', 'a b', 5, null, ['a']]) bad(exp({ name: n as never }));
    for (const c of [[], null, 'x', 5, undefined]) bad(exp({ config: c as never }));
    bad(exp({ kind: 'x' }));
    bad('[]');
    bad('null');
    bad('"x"');
    bad('');
    bad('   ');
    bad(exp({}) + 'x');
    bad('\ufeff' + exp({}));
    expect(parseProfileExport(exp({ name: '42' })).name).toBe('42');
    expect(parseProfileExport(exp({ config: {} })).config).toEqual({});
  });

  it('a digits-only name is refused when importing; the document is unchanged', () => {
    const doc = P('{"profiles":{"a":{}}}');
    const before = JSON.stringify(doc);
    expect(() => importProfile(doc, parseProfileExport(exp({ name: '42' })))).toThrow(/digits/);
    expect(() => importProfile(doc, { name: 'constructor', config: {}, dropped: [] })).toThrow();
    expect(() => importProfile(doc, { name: '__proto__', config: {}, dropped: [] })).toThrow();
    expect(JSON.stringify(doc)).toBe(before);
    expect(importProfile(doc, parseProfileExport(exp({ name: '007' }))).profiles).toHaveProperty('007');
  });

  it('size bound: exactly the limit is read, one byte more is refused saying it counts UTF-8 bytes', () => {
    const base = exp({});
    const pad = (n: number) => base + ' '.repeat(n - base.length);
    expect(parseProfileExport(pad(IMPORT_MAX_BYTES)).name).toBe('imp');
    expect(() => parseProfileExport(pad(IMPORT_MAX_BYTES + 1))).toThrow(
      `Profile not imported: the pasted text is ${IMPORT_MAX_BYTES + 1} bytes as UTF-8, more than the ${IMPORT_MAX_BYTES} bytes Import takes (the most a request to Gentle Shell can carry).`,
    );
  });

  it('hostile texts: never parsed when too large or deep; refused naming the problem; nothing polluted', () => {
    const spy = jest.spyOn(JSON, 'parse');
    const t = '['.repeat(200000);
    expect(() => parseProfileExport(t)).toThrow();
    expect(spy.mock.calls.some((c) => c[0] === t)).toBe(false);
    const deep = '{"a":'.repeat(600) + '1' + '}'.repeat(600);
    expect(() => parseProfileExport(deep)).toThrow();
    expect(spy.mock.calls.some((c) => c[0] === deep)).toBe(false);
    const hostile: [string, RegExp][] = [
      [exp({}).replace('"config":{', '"config":{"__proto__":{"model":"a/b"},'), /^Profile not imported: the key "__proto__" at config would not come back/],
      [exp({}).replace('"config":{', '"config":{"orchestrator":{"model":"x/y"},'), /^Profile not imported: the key "orchestrator" appears twice/],
      [exp({}).replace('"config":{', '"config":{"12":{"model":"x/y"},'), /^Profile not imported: the key "12" at config would not come back/],
      [exp({}).replace('"config":{', '"config":{"x":{"model":"x/y","n":12345678901234567890}},"z":{'), /^Profile not imported: the number 12345678901234567890 at con/],
      [exp({}).replace('"version":1', '"version":1,"big":9007199254740993'), /^Profile not imported: the number 9007199254740993 at big would not come back/],
      [exp({}).replace('"version":1', '"version":1,"big":1e999'), /^Profile not imported: the number 1e999 at big would not come back/],
      [exp({}).replace('"version":1', '"version":1,"big":0.1000000000000000055511151231257827'), /^Profile not imported: the number 0\.1000000000000000055511151231257827 at big would not come back/],
      [exp({}).replace('"version":1', '"__proto__":{"polluted":1},"version":1'), /^Profile not imported: the key "__proto__" at the top would not come back/],
    ];
    for (const [h, why] of hostile) expect(() => parseProfileExport(h)).toThrow(why);
    expect(({} as Rec).polluted).toBeUndefined();
    expect(({} as Rec).model).toBeUndefined();
    spy.mockRestore();
    const c = parseProfileExport(exp({ config: { constructor: { model: 'a/b' }, toString: 'c/d', bad: 5, 'bad name': 'a/b', orchestrator: { model: ' a/b ', effort: 'high', junk: 1 } } }));
    expect(JSON.stringify(c)).toBe('{"name":"imp","config":{"constructor":{"model":"a/b"},"toString":{"model":"c/d"},"orchestrator":{"model":"a/b","thinking":"high"}},"dropped":["bad","bad name"]}');
    expect(Object.getPrototypeOf(c.config)).toBe(Object.prototype);
  });

  it('replace keeps the position and the workflow; a new name is added last', () => {
    const doc = P('{"kind":"k","extra":{"q":1},"profiles":{"a":{"x":{"model":"o/o"}},"b":{"orchestrator":"o/o"},"c":{}},"workflow":{"b":{"orchestratorMode":"full-delegation"}},"active":"b"}');
    const r = importProfile(doc, parseProfileExport(exp({ name: 'b' })));
    expect(JSON.stringify(r)).toBe('{"kind":"k","extra":{"q":1},"profiles":{"a":{"x":{"model":"o/o"}},"b":{"orchestrator":{"model":"a/b"}},"c":{}},"workflow":{"b":{"orchestratorMode":"full-delegation"}},"active":"b"}');
    const r2 = importProfile(doc, parseProfileExport(exp({ name: 'new' })));
    expect(Object.keys(r2.profiles as Rec)).toEqual(['a', 'b', 'c', 'new']);
    expect(r2.workflow).toEqual(doc.workflow);
  });
});

describe('exportText carries the profile’s routing and nothing else of the store', () => {
  it('exactly the profile’s normalized routing, nothing else of the store', () => {
    const doc = P(
      '{"kind":"gentle-pi.agent_model_profiles","version":1,"auth":{"token":"SECRET"},"profiles":{"a":{"orchestrator":{"model":"a/b","effort":"high","tier":"fast","junk":1},"x":"c/d","e":{},"bad":5,"b d":"a/b"},"other":{"orchestrator":"SECRETMODEL/z"}},"workflow":{"a":{"orchestratorMode":"full-delegation"}},"active":"a"}',
    );
    const t = exportText(doc, 'a');
    expect(t).toBe(JSON.stringify({ kind: 'gentle-pi.agent_model_profile', version: 1, name: 'a', config: { orchestrator: { model: 'a/b', thinking: 'high', tier: 'fast' }, x: { model: 'c/d' }, e: {} } }, null, 2) + '\n');
    for (const s of ['SECRET', 'other', 'workflow', 'auth', 'active']) expect(t).not.toContain(s);
    expect(() => exportText(doc, 'other2')).toThrow();
    expect(() => exportText(doc, 'constructor')).toThrow();
  });
});
