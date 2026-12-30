import ts from 'typescript';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by tests */
const fs = require('fs') as { readdirSync(dir: string): string[]; statSync(p: string): { isFile(): boolean; isDirectory(): boolean }; readFileSync(p: string, encoding: 'utf8'): string; existsSync(p: string): boolean };
const path = require('path') as { resolve(...parts: string[]): string; join(...parts: string[]): string; dirname(p: string): string; relative(from: string, to: string): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const ROOT = path.resolve(__dirname, '../..');
const ENDINGS = ['', ...['', '.android', '.ios', '.native', '/index'].flatMap((middle) => ['.ts', '.tsx', '.js'].map((end) => middle + end))];
const known = new Map<string, string[]>();

const isFile = (file: string) => fs.existsSync(file) && fs.statSync(file).isFile();
const named = (file: string) => path.relative(ROOT, file);

export function importsOf(file: string): string[] {
  const before = known.get(file);
  if (before) return before;
  const at = path.join(ROOT, file);
  const found = !/\.[jt]sx?$/.test(file)
    ? []
    : ts
        .preProcessFile(fs.readFileSync(at, 'utf8'), true, true)
        .importedFiles.map(({ fileName }) => fileName)
        .filter((name) => name.startsWith('.'))
        .flatMap((name) => ENDINGS.map((end) => path.resolve(path.dirname(at), name) + end).filter(isFile))
        .map(named);
  known.set(file, found);
  return found;
}

export function reachedFrom(...entries: string[]): Set<string> {
  const reached = new Set<string>();
  const waiting = [...entries];
  for (let file = waiting.pop(); file; file = waiting.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    waiting.push(...importsOf(file));
  }
  return reached;
}

export function sourcesIn(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const file = path.join(dir, name);
    if (fs.statSync(path.join(ROOT, file)).isDirectory()) return sourcesIn(file);
    return /\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) ? [file] : [];
  });
}
