/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readFileSync } = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const FILES = [
  'conversation/ui/StepRow.tsx',
  'conversation/ui/Rows.tsx',
  'conversation/ui/ActivityLine.tsx',
  'conversation/ui/QuestionDialog.tsx',
  'conversation/ui/Composer.tsx',
  'controls/sheets/EffortSheet.tsx',
  'genui/kinds/KanbanView.tsx',
  'genui/kinds/HtmlView.tsx',
  'genui/palette.ts',
  'terminal/page.ts',
];

const LITERAL = /rgba?\(|['"]#[0-9a-fA-F]{3,8}['"]/;

describe('theme colors only', () => {
  it.each(FILES)('%s writes no color of its own', (file) => {
    const code = readFileSync(join(__dirname, '..', '..', file), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*') && !/shadowColor/.test(line));
    expect(code.filter((line) => LITERAL.test(line))).toEqual([]);
  });
});
