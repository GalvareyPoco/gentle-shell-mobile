import type { MachineView } from '../../machines/fleet';
import { placeFor, type CenterSession, type Place } from '../rules';
import type { Recipient } from '../talk';
import { turned, type Turn } from '../turn';

const to = (id: string, subagent?: string) => ({ key: id, sessionId: id, subagent: subagent && { id: subagent } }) as unknown as Recipient;
const asking = ['a', 'b', 'c'].map((key) => ({ key })) as CenterSession[];
const from = (who: Recipient | null, asked: string | null = null): Turn => ({ to: who, asked, way: null });

describe('the way what is shown comes in', () => {
  it.each([
    ['rises from the list', null, to('b'), 'rises'],
    ['falls back to it', to('b'), null, 'falls'],
    ['goes on to a later one', to('a'), to('c'), 'next'],
    ['comes back to an earlier one', to('c'), to('a'), 'back'],
    ['goes on to one that asks nothing', to('a'), to('z'), 'next'],
    ['goes on to a subagent', to('z'), to('z', '1'), 'next'],
    ['comes back from a subagent to its session', to('z', '1'), to('z'), 'back'],
  ])('%s', (_, was, now, way) => {
    expect(turned(from(was), now, null, asking)).toEqual({ to: now, asked: null, way });
  });

  it('goes on to another question of the same, and stays when nothing changed', () => {
    const was = from(to('a'), 'q1');
    expect(turned(was, to('a'), 'q2', asking).way).toBe('next');
    expect(turned(was, to('a'), 'q1', asking)).toBe(was);
  });
});

describe('where a new session starts', () => {
  const at = (machineId: string, root: string, name = root): Place => ({ machineId, machineName: machineId, root, name });
  const machine = (id: string, state = 'connected') => ({ machine: { id }, state, sessions: [] }) as unknown as MachineView;
  const SHOP = at('m1', '/shop');
  const DOCS = at('m1', '/docs');

  it('is the place picked, by the name it has now', () => {
    expect(placeFor(SHOP, DOCS, [DOCS, at('m1', '/shop', 'Store')], [machine('m1')])?.name).toBe('Store');
  });

  it('stays as offered when a better one comes', () => {
    expect(placeFor(null, DOCS, [SHOP, DOCS], [machine('m1')])).toEqual(DOCS);
  });

  it('is kept out of reach and when no session has that folder any more, and another once its machine is gone', () => {
    expect(placeFor(SHOP, null, [], [machine('m1', 'connecting')])).toMatchObject({ machineId: 'm1', root: '/shop' });
    expect(placeFor(SHOP, null, [DOCS], [machine('m1')])).toMatchObject({ machineId: 'm1', root: '/shop' });
    expect(placeFor(SHOP, at('m2', '/docs'), [], [machine('m2')])).toMatchObject({ machineId: 'm2', root: '/docs' });
    expect(placeFor(SHOP, null, [], [])).toBeNull();
  });
});
