import { planMoves } from '../live/moves';
import { layoutMap, type MapWanted } from '../map/mapLayout';
import type { MapLayout } from '../mapShape';
import type { CenterSession, MachineBox } from '../rules';

const session = (id: string, over: Partial<CenterSession> = {}): CenterSession => ({ key: id, machineId: 'm1', machineName: 'Box', sessionId: id, title: id, folder: 'shop', state: 'working', ...over });
const box = (cards: string[], folded: string[] = [], machineId = 'm1'): MachineBox => ({ machineId, name: machineId, connection: 'connected', count: cards.length + folded.length, cards: cards.map((id) => session(id, { machineId })), folded: folded.map((id) => session(id, { machineId, state: 'idle' })) });
const lay = (boxes: MachineBox[], over: Partial<MapWanted> = {}) => layoutMap({ boxes, open: new Set(), most: new Map(), width: 390, scale: 1, ...over });
const SIGHT = { top: 0, bottom: 5000 };
const plan = (was: MapLayout | null, now: MapLayout, over: Partial<Parameters<typeof planMoves>[2]> = {}) => planMoves(was, now, { still: false, sight: SIGHT, ...over });
const top = (layout: MapLayout, key: string) => layout.items.find((item) => item.key === key)!.top;

describe('how the map goes from one state to the next', () => {
  it('is there at once the first time', () => {
    const now = lay([box(['a', 'b'])]);
    const { tracks } = plan(null, now);
    expect(tracks.get('y a')).toEqual({ to: top(now, 'a'), ms: 0 });
    expect(tracks.get('seen a')).toEqual({ to: 1, ms: 0 });
    expect([...tracks.values()].every(({ ms }) => ms === 0)).toBe(true);
  });

  it('shows a new card where it stays, only by opacity, while the others and the box go there in 340 ms', () => {
    const [was, now] = [lay([box(['a', 'c'])]), lay([box(['a', 'b', 'c'])])];
    const { tracks } = plan(was, now);
    expect(tracks.get('y b')).toEqual({ to: top(now, 'b'), ms: 0 });
    expect(tracks.get('seen b')).toEqual({ from: 0, to: 1, ms: 340 });
    expect(tracks.get('y c')).toEqual({ to: top(now, 'c'), ms: 340 });
    expect(tracks.get('seen c')).toEqual({ to: 1, ms: 0 });
    expect(tracks.get('high m1')).toEqual({ to: now.boxes[0].height, ms: 340 });
    expect(tracks.get('y a')).toEqual({ to: top(now, 'a'), ms: 0 });
  });

  it('forgets at once what leaves', () => {
    const { tracks } = plan(lay([box(['a', 'b'])]), lay([box(['b'])]));
    expect([...tracks.keys()].filter((key) => key.endsWith(' a'))).toEqual([]);
  });

  it('brings out of the line that was pressed what it unfolds, and folds it in 220 ms', () => {
    const boxes = [box(['a'], ['i', 'j']), box(['x'], [], 'm2')];
    const [shut, open] = [lay(boxes), lay(boxes, { open: new Set(['m1']) })];
    const unfolds = plan(shut, open).tracks;
    expect(unfolds.get('y i')).toEqual({ from: top(shut, 'm1/fold'), to: top(open, 'i'), ms: 340 });
    expect(unfolds.get('seen i')).toEqual({ from: 0, to: 1, ms: 340 });
    expect(unfolds.get('y m1/fold')?.ms).toBe(0);
    expect(unfolds.get('y x')?.ms).toBe(340);
    const folds = plan(open, shut).tracks;
    expect(folds.get('y x')).toEqual({ to: top(shut, 'x'), ms: 220 });
    expect(folds.has('y i')).toBe(false);
  });

  it('moves nothing that isn’t in sight', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `${i}`);
    const [was, now] = [lay([box(ids)]), lay([box(['new', ...ids])])];
    const { tracks } = plan(was, now, { sight: { top: 0, bottom: 300 } });
    expect(tracks.get('y 0')?.ms).toBe(340);
    expect(tracks.get('y 19')).toEqual({ to: top(now, '19'), ms: 0 });
    expect(plan(was, now, { sight: { top: 900, bottom: 1200 } }).tracks.get('seen new')).toEqual({ to: 1, ms: 0 });
  });

  it('moves nothing with reduced motion or while the map isn’t seen, nor when its width or text changes', () => {
    const [was, now] = [lay([box(['a', 'c'])]), lay([box(['a', 'b', 'c'])])];
    const still = plan(was, now, { still: true });
    expect(still.still).toBe(true);
    expect([...still.tracks.values()].every(({ ms, from }) => ms === 0 && from === undefined)).toBe(true);
    for (const over of [{ width: 700 }, { scale: 2 }]) {
      const turned = plan(was, lay([box(['a', 'b', 'c'])], over));
      expect([...turned.tracks.values()].every(({ ms }) => ms === 0)).toBe(true);
    }
  });
});
