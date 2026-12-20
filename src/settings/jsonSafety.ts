// JavaScript reorders integer-like keys and loses precision on large or very precise numbers, so a
// document holding either is not written back.

import { t } from '../i18n';

export const MAX_DEPTH = 512;

export class TooDeepError extends Error {
  constructor() {
    super(t('native.guard.too_deep', { max: MAX_DEPTH }));
    this.name = 'TooDeepError';
  }
}

export type JsonNode =
  | { kind: 'object'; entries: [string, JsonNode][] }
  | { kind: 'array'; items: JsonNode[] }
  | { kind: 'number'; raw: string }
  | { kind: 'string' }
  | { kind: 'literal' };

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
const SPACE = /[ \t\n\r]*/y;

export function scanJson(text: string): JsonNode {
  let at = 0;
  const fail = (): never => {
    throw new Error(`not JSON at character ${at}`);
  };
  const space = () => {
    SPACE.lastIndex = at;
    SPACE.exec(text);
    at = SPACE.lastIndex;
  };
  const token = (re: RegExp): string | null => {
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m) return null;
    at = re.lastIndex;
    return m[0];
  };
  let depth = 0;
  const value = (): JsonNode => {
    space();
    if ((text[at] === '{' || text[at] === '[') && depth >= MAX_DEPTH) throw new TooDeepError();
    const c = text[at];
    if (c === '{') {
      at += 1;
      depth += 1;
      const entries: [string, JsonNode][] = [];
      space();
      if (text[at] === '}') {
        at += 1;
        depth -= 1;
        return { kind: 'object', entries };
      }
      for (;;) {
        space();
        const key = token(STRING) ?? fail();
        space();
        if (text[at] !== ':') fail();
        at += 1;
        entries.push([JSON.parse(key) as string, value()]);
        space();
        if (text[at] === ',') at += 1;
        else if (text[at] === '}') {
          at += 1;
          depth -= 1;
          return { kind: 'object', entries };
        } else fail();
      }
    }
    if (c === '[') {
      at += 1;
      depth += 1;
      const items: JsonNode[] = [];
      space();
      if (text[at] === ']') {
        at += 1;
        depth -= 1;
        return { kind: 'array', items };
      }
      for (;;) {
        items.push(value());
        space();
        if (text[at] === ',') at += 1;
        else if (text[at] === ']') {
          at += 1;
          depth -= 1;
          return { kind: 'array', items };
        } else fail();
      }
    }
    if (c === '"') {
      token(STRING) ?? fail();
      return { kind: 'string' };
    }
    for (const word of ['true', 'false', 'null']) {
      if (text.startsWith(word, at)) {
        at += word.length;
        return { kind: 'literal' };
      }
    }
    const raw = token(NUMBER) ?? fail();
    return { kind: 'number', raw };
  };
  const root = value();
  space();
  if (at !== text.length) fail();
  return root;
}

function canonical(raw: string): string | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m) return null;
  const [, sign, int, frac = '', exp = '0'] = m;
  let digits = (int + frac).replace(/^0+/, '');
  if (!digits) return `${sign}0`;
  let exponent = BigInt(exp) - BigInt(frac.length);
  const trailing = /0+$/.exec(digits)?.[0].length ?? 0;
  digits = digits.slice(0, digits.length - trailing);
  exponent += BigInt(trailing);
  return `${sign}${digits}e${exponent}`;
}

export function isRoundTripNumber(raw: string): boolean {
  const n = Number(raw);
  if (!Number.isFinite(n)) return false;
  const back = canonical(JSON.stringify(n));
  return back !== null && back === canonical(raw);
}

export const PROTO_KEY = '__proto__';

/** A key JavaScript moves to the front of every object (an array index, ECMA-262 "array index"). */
export function isIndexKey(key: string): boolean {
  return /^(0|[1-9]\d*)$/.test(key) && Number(key) < 4294967295;
}

function child(node: JsonNode, key: string): JsonNode | null {
  if (node.kind !== 'object') return null;
  const entry = node.entries.find(([k]) => k === key);
  return entry ? entry[1] : null;
}

export function roundTripProblems(root: JsonNode, path: readonly string[] = []): string[] | null {
  let node: JsonNode | null = root;
  for (const key of path) {
    node = node && child(node, key);
    if (!node) return null;
  }
  const problems: string[] = [];
  const walk = (n: JsonNode, where: string) => {
    if (n.kind === 'number') {
      if (!isRoundTripNumber(n.raw)) problems.push(`the number ${n.raw} at ${where || 'the top'}`);
    } else if (n.kind === 'array') {
      n.items.forEach((item, i) => walk(item, `${where}[${i}]`));
    } else if (n.kind === 'object') {
      const seen = new Set<string>();
      const twice = new Set<string>();
      for (const [key] of n.entries) {
        if (seen.has(key)) twice.add(key);
        seen.add(key);
      }
      for (const key of twice) problems.push(`the key "${key}" appears twice at ${where || 'the top'}`);
      for (const [key] of n.entries) if (isIndexKey(key) || key === PROTO_KEY) problems.push(`the key "${key}" at ${where || 'the top'}`);
      for (const [key, value] of n.entries) walk(value, where ? `${where}.${key}` : key);
    }
  };
  walk(node, '');
  return problems;
}

export function valueSafety(text: string, path: readonly string[] = []): string[] | null {
  let root: JsonNode;
  try {
    root = scanJson(text);
  } catch (error) {
    if (error instanceof TooDeepError) return [error.message];
    return null;
  }
  return roundTripProblems(root, path);
}
