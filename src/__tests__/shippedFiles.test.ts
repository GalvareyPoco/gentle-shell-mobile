import ts from 'typescript';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const fs = require('fs') as { readdirSync(dir: string): string[]; statSync(p: string): { isFile(): boolean; isDirectory(): boolean }; readFileSync(p: string, encoding: 'utf8'): string; existsSync(p: string): boolean };
const path = require('path') as { resolve(...parts: string[]): string; join(...parts: string[]): string; dirname(p: string): string; relative(from: string, to: string): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const ROOT = path.resolve(__dirname, '../..');
const ENDINGS = ['', ...['', '.android', '.ios', '.native', '/index'].flatMap((middle) => ['.ts', '.tsx', '.js'].map((end) => middle + end))];
const TEST_ONLY = /^src\/testing\/|(^|\/)__tests__\/|\.test\.tsx?$/;

const isFile = (file: string) => fs.existsSync(file) && fs.statSync(file).isFile();
const named = (file: string) => path.relative(ROOT, file);

function importsOf(file: string): string[] {
  return ts
    .preProcessFile(fs.readFileSync(file, 'utf8'), true, true)
    .importedFiles.map((found) => found.fileName)
    .filter((name) => name.startsWith('.'))
    .flatMap((name) => ENDINGS.map((end) => path.resolve(path.dirname(file), name) + end).filter(isFile));
}

function reachedFrom(entry: string): Set<string> {
  const reached = new Set<string>();
  const waiting = [entry];
  for (let file = waiting.pop(); file; file = waiting.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    if (/\.[jt]sx?$/.test(file)) waiting.push(...importsOf(file));
  }
  return reached;
}

function sources(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) ? [full] : [];
  });
}

describe('what the app ships', () => {
  const shipped = [...reachedFrom(path.join(ROOT, 'index.ts'))].map(named);

  it('follows the imports from the entry to the fakes of the demo relay', () => {
    expect(shipped).toEqual(expect.arrayContaining(['App.tsx', 'src/shell/Shell.tsx', 'src/relay/fakeTransport.ts', 'src/relay/fakeConversation.ts']));
  });

  it('has no test and no test helper', () => {
    expect(shipped.filter((file) => TEST_ONLY.test(file))).toEqual([]);
  });

  it('has every file of src that is not in src/testing or a test: what only tests use lives in src/testing', () => {
    const files = sources(path.join(ROOT, 'src')).map(named);
    expect(files.filter((file) => !TEST_ONLY.test(file) && !shipped.includes(file))).toEqual([]);
  });
});
