import { gradientShapeProblems } from '../../testing/gradientShapes';

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readdirSync, readFileSync, statSync } = require('fs') as {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
  statSync(path: string): { isDirectory(): boolean };
};
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

it('in the app’s sources every gradient-filled shape has a static size, every animated one is clamped, and every gradient has at least two stops', () => {
  const src = join(__dirname, '..', '..');
  const files: string[] = [];
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== 'node_modules') visit(path);
      } else if (name.endsWith('.tsx')) files.push(path);
    }
  };
  visit(src);
  const bad: string[] = [];
  let shapes = 0;
  for (const file of files) {
    const found = gradientShapeProblems(file.slice(src.length), readFileSync(file, 'utf8'));
    shapes += found.shapes;
    bad.push(...found.problems);
  }
  expect(files.length).toBeGreaterThan(10);
  // Surge's six soft glows, the effort slider's paint and the primary button's: the scan sees them all.
  expect(shapes).toBeGreaterThanOrEqual(8);
  expect(bad).toEqual([]);
});
