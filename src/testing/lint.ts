/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by tests */
const { spawnSync } = require('child_process') as { spawnSync(file: string, args: string[], options: { cwd: string; input: string; encoding: 'utf8' }): { stdout: string; stderr: string } };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

export interface Sample {
  file: string;
  code: string;
}

const LINT_ALL = `
const { ESLint } = require('eslint');
const samples = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const eslint = new ESLint();
Promise.all(samples.map(({ file, code }) => eslint.lintText(code, { filePath: file })))
  .then((results) => process.stdout.write(JSON.stringify(results.map(([result]) => result.messages))));
`;

export function linesRefused(rule: string, samples: Sample[]): number[][] {
  const { stdout, stderr } = spawnSync('node', ['-e', LINT_ALL], { cwd: join(__dirname, '..', '..'), input: JSON.stringify(samples), encoding: 'utf8' });
  if (!stdout) throw new Error(stderr);
  const results = JSON.parse(stdout) as { ruleId: string | null; fatal?: boolean; message: string; line: number }[][];
  return results.map((messages) => {
    const fatal = messages.find((m) => m.fatal);
    if (fatal) throw new Error(fatal.message);
    return messages.filter((m) => m.ruleId === rule).map((m) => m.line);
  });
}
