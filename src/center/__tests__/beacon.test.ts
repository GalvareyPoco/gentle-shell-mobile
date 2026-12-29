import { beaconOf } from '../beacon';
import type { CenterSession, CenterSessionState } from '../rules';

const sessions = (...states: CenterSessionState[]) => states.map((state, i) => ({ key: `m/${i}`, state }) as CenterSession);

describe('what the Command center’s button tells', () => {
  it.each([
    ['who needs the person, over all the rest', ['idle', 'finished', 'working', 'failed', 'needs', 'needs'], { group: 'needs', count: 2, moves: 'beats' }],
    ['a failure, and that others go on working', ['idle', 'finished', 'working', 'failed'], { group: 'failed', count: 1, moves: 'breathes' }],
    ['a failure with nobody at work, still', ['failed', 'finished', 'failed'], { group: 'failed', count: 2, moves: null }],
    ['who works, over what is to review', ['finished', 'working', 'idle', 'working', 'working'], { group: 'working', count: 3, moves: 'breathes' }],
    ['what is to review, over the paused', ['asleep', 'finished', 'idle'], { group: 'review', count: 1, moves: null }],
    ['the paused, asleep or not', ['asleep', 'idle', 'away'], { group: 'paused', count: 2, moves: null }],
    ['nothing of sessions out of reach', ['away', 'away'], { group: null, count: 0, moves: null }],
    ['nothing with no sessions', [], { group: null, count: 0, moves: null }],
  ] as [string, CenterSessionState[], object][])('is %s', (_what, states, tells) => {
    expect(beaconOf(sessions(...states))).toEqual(tells);
  });
});
