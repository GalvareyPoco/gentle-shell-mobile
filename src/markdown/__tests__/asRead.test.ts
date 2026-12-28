import { asRead } from '../asRead';

describe('an answer as it is read', () => {
  it.each<[string, string, string]>([
    ['headings and paragraphs, with their lines and a blank line between blocks', '## Three entries\nOne\ntwo\n\n\nEnd.\n### Closed ###', 'Three entries\n\nOne\ntwo\n\nEnd.\n\nClosed'],
    ['emphasis, also nested', '**three** _four_ *five* ~~six~~ __a *b*__', 'three four five six a b'],
    ['inline code, whatever is in it', 'Run `npm **x** \\* #` now', 'Run npm **x** \\* # now'],
    ['a quote, with its blocks', '> **Note**\n> second\n>\n> - one\n>\n> > deep', 'Note\nsecond\n\n• one\n\ndeep'],
    ['lists with a bullet or their number', '- a\n* b\n\nThen\n\n3. three\n4. four', '• a\n• b\n\nThen\n\n3. three\n4. four'],
    ['nested lists, each under its item', '- a\n  more\n  - b\n    1. c\n       - d\n  - e\n- f', '• a\n  more\n  • b\n    1. c\n       • d\n  • e\n• f'],
    ['tasks, done and pending', '- [x] ship **it**\n- [ ] test it\n  - [X] here\n\n1. [ ] first', '☑ ship it\n☐ test it\n  ☑ here\n\n1. ☐ first'],
    ['a fenced block exactly, without its fence and language', 'See:\n```md\n## Not a *title*\n\n  - `x` \\* [a](b)\n\t> q  \n```\nafter', 'See:\n\n## Not a *title*\n\n  - `x` \\* [a](b)\n\t> q  \n\nafter'],
    ['a fenced block in a list item exactly too', '1. Run\n   ```sh\n   if x; then\n     y\n   fi\n   ```\n2. Done', '1. Run\n\nif x; then\n  y\nfi\n2. Done'],
    ['a link with its address after it', 'See [the **docs**](https://x.dev/a "Title").', 'See the docs (https://x.dev/a).'],
    ['a link to a file, which the app does not open', '[the parser](src/parse.ts)', 'the parser (src/parse.ts)'],
    ['a link whose text is its address, once', '[https://x.dev/a](https://x.dev/a) <https://y.dev> https://z.dev [x.dev](https://x.dev/) [me@x.dev](mailto:me@x.dev)', 'https://x.dev/a https://y.dev https://z.dev x.dev me@x.dev'],
    ['an image as its description', '![A cat](https://x.dev/cat.png) and ![a dog](dog.png)', 'A cat and a dog'],
    ['a table with a line per row and its cells apart', '| Name | **Size** |\n|:--|--:|\n| a \\| b | `1` |\n| c |', 'Name   Size\na | b   1\nc'],
    ['escaped characters, without the backslash', '\\*not italic\\* \\# \\_a\\_ \\[x\\]\n\\- no item\n1\\. no number', '*not italic* # _a_ [x]\n- no item\n1. no number'],
    ['backslashes that escape nothing', 'C:\\dir\\.app \\\\server \\d+', 'C:\\dir\\.app \\\\server \\d+'],
    ['a half-written fence', 'So:\n\n```ts\nconst a = **1', 'So:\n\nconst a = **1'],
    ['half-written emphasis', '**done** and **half', 'done and **half'],
    ['a rule as a line', 'a\n\n---\n\nb', 'a\n\n———\n\nb'],
    ['nothing for a block without text', 'a\n\n```\n```\n\nb\n\n- \n- c', 'a\n\nb\n\n•\n• c'],
  ])('%s', (_, source, read) => {
    expect(asRead(source)).toBe(read);
  });
});
