import { t } from '../../i18n';
import { colors } from '../../theme';
import { beaconOf, faceOf } from '../beacon';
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

describe('how it is drawn and said', () => {
  const face = (...states: CenterSessionState[]) => faceOf(t, beaconOf(sessions(...states)));
  const lit = ({ edges }: ReturnType<typeof faceOf>) => edges.filter(({ on }) => on).map(({ group, color }) => [group, color]);

  it('has a number only while someone needs the person, 99+ at most, and all of it in words', () => {
    expect(face('needs', 'failed')).toMatchObject({ number: '1', label: 'Command center · 1 session needs you' });
    expect(face(...Array.from({ length: 99 }, () => 'needs' as const)).number).toBe('99');
    expect(face(...Array.from({ length: 120 }, () => 'needs' as const))).toMatchObject({ number: '99+', label: 'Command center · 120 sessions need you' });
    expect(face('failed', 'failed')).toMatchObject({ number: null, label: 'Command center · 2 failed' });
  });

  it('lights the border of one group, or of none', () => {
    expect(lit(face('working', 'idle'))).toEqual([['working', colors.accent]]);
    expect(face('away')).toMatchObject({ label: 'Command center', number: null });
    expect(lit(face('away'))).toEqual([]);
  });
});
