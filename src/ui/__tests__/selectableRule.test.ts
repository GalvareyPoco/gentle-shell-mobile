/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { spawnSync } = require('child_process') as { spawnSync(file: string, args: string[], options: { cwd: string; input: string; encoding: 'utf8' }): { stdout: string; stderr: string } };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const root = join(__dirname, '..', '..', '..');

function lint(file: string, code: string): string[] {
  const { stdout, stderr } = spawnSync('node', ['node_modules/eslint/bin/eslint.js', '--stdin', '--stdin-filename', file, '--format', 'json'], { cwd: root, input: code, encoding: 'utf8' });
  if (!stdout) throw new Error(stderr);
  return (JSON.parse(stdout) as { messages: { ruleId: string; message: string }[] }[])[0].messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
}

const CODE = "import { Text } from 'react-native';\n\nexport const Note = () => <Text selectable>note</Text>;\n";

describe('the lint rule against text selectable in place', () => {
  it('fires on a `selectable` prop and says what to use instead', () => {
    const [message, ...more] = lint('src/conversation/ui/Note.tsx', CODE);
    expect(more).toEqual([]);
    expect(message).toMatch(/src\/ui\/Copyable/);
  }, 60_000);

  it('leaves the shared field and the short single values alone', () => {
    expect(lint('src/ui/SelectableText.tsx', CODE)).toEqual([]);
    expect(lint('src/terminal/ui/LinkSheet.tsx', CODE)).toEqual([]);
  }, 60_000);
});
