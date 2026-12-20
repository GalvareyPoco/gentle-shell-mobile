import { isIndexKey, isRoundTripNumber, MAX_DEPTH, roundTripProblems, scanJson, valueSafety } from '../jsonSafety';

describe('isRoundTripNumber', () => {
  it.each(['0', '3', '-12', '5000', '0.1', '1.5', '1e2', '1E-7', '2.50', '9007199254740991', '-0.25'])('%s comes back as the same value', (raw) => {
    expect(isRoundTripNumber(raw)).toBe(true);
  });

  it.each(['12345678901234567890', '0.10000000000000000001', '1e400', '-1e400', '9007199254740993', '-0', '1e-400'])('%s does not', (raw) => {
    expect(isRoundTripNumber(raw)).toBe(false);
  });
});

describe('isIndexKey', () => {
  it('is what JavaScript moves to the front of an object', () => {
    for (const key of ['0', '2', '9', '10', '4294967294']) expect(isIndexKey(key)).toBe(true);
    for (const key of ['01', '-1', '1.0', '4294967295', 'a1', '', ' 1', 'balanced']) expect(isIndexKey(key)).toBe(false);
  });
});

describe('roundTripProblems', () => {
  const at = (text: string, ...path: string[]) => roundTripProblems(scanJson(text), path);

  it('a plain document has none', () => {
    expect(at('{"kind":"k","version":1,"profiles":{"balanced":{"scout":{"model":"a/b"}}},"teamNotes":{"since":3}}')).toEqual([]);
  });

  it('names each number that would change, wherever it is', () => {
    expect(at('{"a":12345678901234567890,"b":[1,0.10000000000000000001],"c":{"d":1e400}}')).toEqual([
      'the number 12345678901234567890 at a',
      'the number 0.10000000000000000001 at b[1]',
      'the number 1e400 at c.d',
    ]);
  });

  it('names integer-like keys, which JavaScript would reorder', () => {
    expect(at('{"profiles":{"balanced":{},"10":{},"9":{},"2":{},"deep":{}}}')).toEqual(['the key "10" at profiles', 'the key "9" at profiles', 'the key "2" at profiles']);
  });

  it('looks only under the path asked for', () => {
    const text = '{"ok":true,"data":{"revision":"r","value":{"x":12345678901234567890}},"other":1e400}';
    expect(at(text, 'data', 'value')).toEqual(['the number 12345678901234567890 at x']);
    expect(at(text, 'data', 'missing')).toBeNull();
  });

  it('names a key that appears twice in one object (JavaScript keeps only the last)', () => {
    expect(at('{"profiles":{"balanced":{},"deep":{},"balanced":{"x":1}}}')).toEqual(['the key "balanced" appears twice at profiles']);
  });

  it('refuses text that is not JSON', () => {
    expect(() => scanJson('{"a":')).toThrow();
    expect(() => scanJson('{"a":1} x')).toThrow();
  });
});

// What a store's value may hold and still be written back value-identical, and what makes it
// unsafe.
describe('valueSafety: the verifier’s table', () => {
  const doc = (inner: string) => `{"data":{"value":${inner}}}`;
  const check = (inner: string) => valueSafety(doc(inner), ['data', 'value']);

  it.each([
    ['-0', '{"n":-0}'],
    ['-0.0', '{"n":-0.0}'],
    ['1e400', '{"n":1e400}'],
    ['1e-400', '{"n":1e-400}'],
    ['123456789012345678', '{"n":123456789012345678}'],
    ['9007199254740993', '{"n":9007199254740993}'],
    ['a long 0.1000000000000000055…', '{"n":0.1000000000000000055511151231257827021181583404541015625}'],
    ['the key "10"', '{"10":true}'],
    ['the key "4294967294"', '{"4294967294":true}'],
    ['a duplicate key', '{"a":1,"a":2}'],
  ])('flags %s', (_what, inner) => {
    const problems = check(inner);
    expect(problems).not.toBeNull();
    expect(problems!.length).toBeGreaterThan(0);
  });

  it.each([
    ['0.1', '{"n":0.1}'],
    ['1E2', '{"n":1E2}'],
    ['1.0', '{"n":1.0}'],
    ['1e21', '{"n":1e21}'],
    ['2^53', '{"n":9007199254740992}'],
    ['the largest double', '{"n":1.7976931348623157e308}'],
    ['the key "4294967295" (not an array index)', '{"4294967295":true}'],
  ])('passes %s', (_what, inner) => {
    expect(check(inner)).toEqual([]);
  });

  it('a 200,000-deep document is unsafe, never a crash', () => {
    const depth = 200000;
    const deep = `${'['.repeat(depth)}${']'.repeat(depth)}`;
    let result: string[] | null = null;
    expect(() => (result = check(deep))).not.toThrow();
    expect(result).not.toBeNull();
    expect(result!.length).toBeGreaterThan(0);
    expect(result![0]).toMatch(/nests deeper than \d+ levels/);
  });

  it('null when the text is not JSON or has no value at the path', () => {
    expect(valueSafety('{"data":', ['data', 'value'])).toBeNull();
    expect(valueSafety('{"data":{}}', ['data', 'value'])).toBeNull();
  });
});

describe('__proto__, constructor and prototype as keys (A8)', () => {
  it('a "__proto__" key anywhere makes the value unsafe to write back (the store is read-only), named where it is', () => {
    expect(valueSafety('{"__proto__":{"x":1}}')).toEqual(['the key "__proto__" at the top']);
    expect(valueSafety('{"profiles":{"a":{"__proto__":1}}}')).toEqual(['the key "__proto__" at profiles.a']);
    expect(valueSafety('{"a":[{"__proto__":null}]}')).toEqual(['the key "__proto__" at a[0]']);
    // Written with an escape, it is the same key.
    expect(valueSafety('{"\\u005f_proto__":1}')).toEqual(['the key "__proto__" at the top']);
  });

  it('"constructor" and "prototype" come back as read: no problem', () => {
    expect(valueSafety('{"constructor":1,"prototype":{"constructor":[]}}')).toEqual([]);
  });

  it('scanning never pollutes Object.prototype', () => {
    valueSafety('{"__proto__":{"polluted":true},"a":{"__proto__":{"polluted":true}}}');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('the third verification’s tables (no false negatives)', () => {
  it.each(['-0', '-0.0', '1e400', '1e-400', '123456789012345678', '9007199254740993', '0.1000000000000000055511151231257827', '18446744073709551616'])('%s is flagged', (n) => {
    expect(valueSafety(`{"a":${n}}`)).toEqual([`the number ${n} at a`]);
  });

  it.each(['0.1', '1E2', '1.0', '1e21', '9007199254740992', '1.7976931348623157e308', '0', '-1', '0.5e1'])('%s is safe', (n) => {
    expect(valueSafety(`{"a":${n}}`)).toEqual([]);
  });

  it('index keys up to 2^32 - 2, repeated keys (also through an escape), and the depth bound', () => {
    expect(valueSafety('{"10":1}')).toHaveLength(1);
    expect(valueSafety('{"4294967294":1}')).toHaveLength(1);
    expect(valueSafety('{"4294967295":1}')).toEqual([]);
    expect(valueSafety('{"a":1,"a":2}')).toEqual(['the key "a" appears twice at the top']);
    expect(valueSafety('{"a":1,"\\u0061":2}')).toEqual(['the key "a" appears twice at the top']);
    const deep = (n: number) => '['.repeat(n) + ']'.repeat(n);
    expect(valueSafety(deep(MAX_DEPTH))).toEqual([]);
    expect(valueSafety(deep(MAX_DEPTH + 1))).toEqual([`the document nests deeper than ${MAX_DEPTH} levels`]);
    expect(valueSafety(deep(200000))).toEqual([`the document nests deeper than ${MAX_DEPTH} levels`]);
  });

  it.each([
    '{"a":"x\\\\","b":12345678901234567890}',
    '{"a":"\\u0022","b":12345678901234567890}',
    '{"a":"\\"","b":1e400}',
    '{"a":[1,12345678901234567890]}',
    '[12345678901234567890,{"k":-0}]',
    '{"a":1,"b":{"c":[0.1000000000000000055511151231257827]}}',
    '{"a":"\\\\\\"}',
    '{"a":1}x',
    '{"a":01}',
    '{"a":1.}',
    '{"a":.5}',
    '{"a":+1}',
    '{"a":1e}',
    '{"a":NaN}',
    '{"a":tru}',
    ' {"a" : 1 } ',
    '{"a":1,}',
    '[1,]',
    '{"a":"\u0001"}',
    '{"a":-}',
    '{"a":[1e400]}',
    '[-0]',
    '{"__proto__":1,"__proto__":2}',
    '{"a":1}{"b":2}',
    '',
    '{"a":"\\ud800"}',
    '{"a":"\\x"}',
  ])('the scanner agrees with JSON.parse on what is JSON: %j', (text) => {
    let valid = true;
    try {
      JSON.parse(text);
    } catch {
      valid = false;
    }
    expect(valueSafety(text) !== null).toBe(valid);
  });
});
