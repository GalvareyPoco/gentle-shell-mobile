import { reachedFrom, sourcesIn } from '../testing/importGraph';

const TEST_ONLY = /^src\/testing\/|(^|\/)__tests__\/|\.test\.tsx?$/;

describe('what the app ships', () => {
  const shipped = [...reachedFrom('index.ts')];

  it('follows the imports from the entry to the fakes of the demo relay', () => {
    expect(shipped).toEqual(expect.arrayContaining(['App.tsx', 'src/shell/Shell.tsx', 'src/relay/fakeTransport.ts', 'src/relay/fakeConversation.ts']));
  });

  it('has no test and no test helper', () => {
    expect(shipped.filter((file) => TEST_ONLY.test(file))).toEqual([]);
  });

  it('has every file of src that is not in src/testing or a test: what only tests use lives in src/testing', () => {
    expect(sourcesIn('src').filter((file) => !TEST_ONLY.test(file) && !shipped.includes(file))).toEqual([]);
  });
});
