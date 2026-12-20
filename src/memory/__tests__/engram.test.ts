import { RECENT_PAGE, engramBody, parseObservations, parseProjects, readFor } from '../engram';

describe('Engram reads', () => {
  it('an empty search browses the newest (one more, to know if there are more), a query searches', () => {
    expect(readFor({ query: '', project: 'shop', shown: RECENT_PAGE })).toEqual({ kind: 'recent', project: 'shop', limit: 61 });
    expect(readFor({ query: '  ', project: null, shown: 60 })).toEqual({ kind: 'recent', limit: 61 });
    expect(readFor({ query: ' auth bug ', project: 'shop', shown: 60 })).toEqual({ kind: 'search', q: 'auth bug', project: 'shop', limit: 40 });
    expect(readFor({ query: 'auth', project: null, shown: 60 })).toEqual({ kind: 'search', q: 'auth', limit: 40 });
  });

  it('takes a success’s body, else Engram’s error or its status', () => {
    expect(engramBody({ status: 200, body: [1] })).toEqual([1]);
    expect(() => engramBody({ status: 404, body: { error: 'project not found' } })).toThrow('project not found');
    expect(() => engramBody({ status: 500 })).toThrow('Engram answered 500 without JSON');
    expect(() => engramBody({ status: 502, body: {} })).toThrow('Engram answered 502');
  });

  it('parses observations, leaving out ones without an id', () => {
    expect(
      parseObservations([
        { id: 3, type: 'decision', title: 'Use Expo', content: 'Because', project: 'shop', scope: 'project', topic_key: 'x', created_at: '2026-12-01 10:00:00' },
        { title: 'no id' },
      ]),
    ).toEqual([
      { id: 3, type: 'decision', title: 'Use Expo', content: 'Because', project: 'shop', scope: 'project', topicKey: 'x', createdAt: '2026-12-01 10:00:00', updatedAt: '' },
    ]);
    expect(parseObservations({ not: 'a list' })).toEqual([]);
  });

  it('lists projects most memories first, then by name', () => {
    expect(
      parseProjects({
        projects: [
          { name: 'b', observation_count: 2 },
          { name: 'a', observation_count: 2 },
          { name: 'c', observation_count: 9 },
          { name: '', observation_count: 1 },
          { name: 'd' },
        ],
      }),
    ).toEqual([
      { name: 'c', memories: 9 },
      { name: 'a', memories: 2 },
      { name: 'b', memories: 2 },
      { name: 'd', memories: 0 },
    ]);
  });
});
