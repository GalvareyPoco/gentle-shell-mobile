import en from '../../i18n/locales/en.json';
import es from '../../i18n/locales/es.json';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { closesTab, menuCommands, parseCommands, slashMatches, type SlashCommand } from '../slash';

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

describe('the order of the / menu (commands.rs slash_matches)', () => {
  const command = (name: string): SlashCommand => ({ name, description: '', source: '' });
  const commands = ['nan-mcp', 'mcp-tools', 'model', 'mcp', 'old-mcp'].map(command);
  const names = (text: string, list = commands) => slashMatches(text, list).map((c) => c.name);

  it('the exact name first, then the names that start with it, then the rest, each group in the menu’s order', () => {
    expect(names('/mcp')).toEqual(['mcp', 'mcp-tools', 'nan-mcp', 'old-mcp']);
    expect(names('/m')).toEqual(['mcp-tools', 'model', 'mcp', 'nan-mcp', 'old-mcp']);
  });

  it('a bare slash keeps the order as it is, a nameless command included', () => {
    expect(names('/')).toEqual(['nan-mcp', 'mcp-tools', 'model', 'mcp', 'old-mcp']);
    expect(names('/', [command('mcp'), command('')])).toEqual(['mcp', '']);
  });
});

describe('/exit and /quit', () => {
  afterEach(() => resetLanguageForTest());

  it('only the bare command closes the tab: plain words, arguments and other names go to the agent', () => {
    for (const text of ['/exit', '/quit', ' /exit ', '/quit\n']) expect(closesTab(text)).toBe(true);
    for (const text of ['exit', 'quit', '/exit now', '/quit now', '/exits', '/Exit', 'see /exit', '/']) expect(closesTab(text)).toBe(false);
  });

  it('are listed after the agent’s commands with a true sentence, once, and only where a tab can close', () => {
    const agent = [...COMMANDS, { name: 'quit', description: 'Quit Pi', source: 'builtin' }];
    expect(menuCommands(agent, true).map((c) => c.name)).toEqual(['compact', 'skill:commit', 'review', 'exit', 'quit']);
    expect(menuCommands(agent, false).map((c) => c.name)).toEqual(['compact', 'skill:commit', 'review']);
    const words = () => menuCommands([], true).map((c) => c.description);
    expect(words()).toEqual([en['native.layout.close_why'], en['native.layout.close_why']]);
    setLanguageForTest('es');
    expect(words()).toEqual([es['native.layout.close_why'], es['native.layout.close_why']]);
  });
});
