import en from '../../i18n/locales/en.json';
import es from '../../i18n/locales/es.json';

/* eslint-disable @typescript-eslint/no-require-imports -- the app has no Node types; the test reads its own sources */
const { readdirSync, readFileSync, statSync } = require('fs') as {
  readdirSync(p: string): string[];
  readFileSync(p: string, encoding: 'utf8'): string;
  statSync(p: string): { isDirectory(): boolean };
};
const { join, relative } = require('path') as { join(...parts: string[]): string; relative(from: string, to: string): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const SRC = join(__dirname, '..', '..');
const ROOTS = ['genui', 'git', 'controls'].map((d) => join(SRC, d));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const PLAIN = /(?<![\w.$])(?:t|tk|K|k|tx)\(\s*(['"])([^'"\n]+)\1/g;
const PLURAL = /(?:\.n\(\s*|(?<![\w.$])pk\(\s*)(['"])([^'"\n]+)\1/g;

interface Use {
  file: string;
  key: string;
}

function uses(pattern: RegExp): Use[] {
  return ROOTS.flatMap(sources).flatMap((path) => {
    const text = readFileSync(path, 'utf8');
    return [...text.matchAll(pattern)].map((m) => ({ file: relative(SRC, path), key: m[2] }));
  });
}

const catalogs = { en: en as Record<string, string>, es: es as Record<string, string> };
const missing = (keys: Use[]) =>
  Object.entries(catalogs).flatMap(([lang, catalog]) => keys.filter((u) => !(u.key in catalog)).map((u) => `${lang}: ${u.key} (${u.file})`));

describe('generated UI text keys', () => {
  const plain = uses(PLAIN);
  const plural = uses(PLURAL);

  it('finds the keys it guards', () => {
    expect(plain.length).toBeGreaterThan(100);
    expect(plural.length).toBeGreaterThan(0);
  });

  it('every literal key is in English and Spanish', () => {
    expect(missing(plain)).toEqual([]);
  });

  it('every plural key has its .one and .other forms in English and Spanish', () => {
    const forms = plural.flatMap((u) => [`${u.key}.one`, `${u.key}.other`].map((key) => ({ ...u, key })));
    expect(missing(forms)).toEqual([]);
  });
});
