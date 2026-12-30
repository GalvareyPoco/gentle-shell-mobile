import { importsOf, reachedFrom, sourcesIn } from '../testing/importGraph';

const CENTER = sourcesIn('src/center').filter((file) => !file.includes('/__tests__/'));

const crossings = (from: string, to: string) =>
  CENTER.filter((file) => file.startsWith(from)).flatMap((file) =>
    importsOf(file)
      .filter((other) => other.startsWith(to))
      .map((other) => `${file} → ${other}`),
  );

describe('the folders of the Command center (docs/architecture.md)', () => {
  it('go one way: phone/ and MachineMap.tsx take map/, and map/ takes live/', () => {
    expect(crossings('src/center/phone/', 'src/center/map/')).not.toEqual([]);
    expect(crossings('src/center/MachineMap.tsx', 'src/center/map/')).not.toEqual([]);
    expect(crossings('src/center/map/', 'src/center/live/')).not.toEqual([]);
  });

  it.each([
    ['live/', 'map/'],
    ['live/', 'phone/'],
    ['live/', 'MachineMap.tsx'],
    ['map/', 'phone/'],
    ['map/', 'MachineMap.tsx'],
  ])('%s takes nothing of %s', (from, to) => {
    expect(crossings(`src/center/${from}`, `src/center/${to}`)).toEqual([]);
  });

  it('have no file that comes back to itself by its imports', () => {
    expect(CENTER.length).toBeGreaterThan(40);
    expect(CENTER.filter((file) => reachedFrom(...importsOf(file)).has(file))).toEqual([]);
  });
});
