import { importsOf, sourcesIn } from '../../testing/importGraph';

const CENTER = 'src/center/';
const OPEN = ['src/center/beacon.ts', 'src/center/context.ts', 'src/center/onScreen.ts'];
const SHELL = sourcesIn('src/shell').filter((file) => !file.includes('/__tests__/'));

const taken = SHELL.flatMap((file) =>
  importsOf(file)
    .filter((other) => other.startsWith(CENTER))
    .map((other) => [file, other]),
);

describe('what the shell takes of the Command center (docs/architecture.md)', () => {
  it('is its stores, whether it is in sight and what its button tells, and none of its insides', () => {
    expect([...new Set(taken.map(([, other]) => other))].sort()).toEqual(OPEN);
  });

  it('is only what it tells for the button and the row', () => {
    for (const file of ['src/shell/CenterButton.tsx', 'src/shell/CenterEntry.tsx']) {
      expect([...new Set(taken.filter(([from]) => from === file).map(([, other]) => other))]).toEqual(['src/center/beacon.ts']);
    }
  });
});
