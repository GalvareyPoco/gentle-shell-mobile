import { parseCommands, slashMatches } from '../slash';

const COMMANDS = parseCommands({
  data: {
    commands: [
      { name: 'compact', description: 'Compact the context', source: 'builtin' },
      { name: 'gentle:desktop', description: 'Handle a versioned Gentle Desktop RPC request', source: 'extension' },
      { name: 'skill:commit', description: 'Write a commit', source: 'skill' },
      { name: 'review', description: 'Review the changes', source: 'prompt' },
      { description: 'no name' },
    ],
  },
});

describe('slash commands', () => {
  it('parses get_commands, leaving out the Desktop channel and nameless entries', () => {
    expect(COMMANDS.map((c) => c.name)).toEqual(['compact', 'skill:commit', 'review']);
    expect(COMMANDS[0]).toEqual({ name: 'compact', description: 'Compact the context', source: 'builtin' });
  });

  it('offers every command for a bare slash, in order', () => {
    expect(slashMatches('/', COMMANDS).map((c) => c.name)).toEqual(['compact', 'skill:commit', 'review']);
  });

  it('filters by what follows the slash, anywhere in the name (slash_menu.rs `contains`)', () => {
    expect(slashMatches('/com', COMMANDS).map((c) => c.name)).toEqual(['compact', 'skill:commit']);
    expect(slashMatches('/view', COMMANDS).map((c) => c.name)).toEqual(['review']);
    expect(slashMatches('/zzz', COMMANDS)).toEqual([]);
  });

  it('is closed unless the text starts with a slash and has no space yet', () => {
    expect(slashMatches('compact', COMMANDS)).toEqual([]);
    expect(slashMatches(' /compact', COMMANDS)).toEqual([]);
    expect(slashMatches('/compact now', COMMANDS)).toEqual([]);
  });
});
