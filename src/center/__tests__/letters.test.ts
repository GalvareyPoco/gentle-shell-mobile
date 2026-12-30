import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { tabKey } from '../../state/tabs';
import { FakeClock } from '../../testing/fakeClock';
import { pump } from '../../testing/relayHarness';
import { Letters } from '../live/letters';

const entry = (id: string, title: string): SessionEntry => ({ id, title, cwd: '/home/me/shop', state: 'working', since: 1, sessionFile: `/s/2026_pi-${id}.jsonl` }) as SessionEntry;
const letter = (over: RelayMessage = {}): RelayMessage => ({ id: 'm1', from: {}, to: { session: 'pi-b', name: 'Old name' }, said: 'message', text: 'Hi', ...over });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
});

async function world() {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const box = transport.addHost('box', 47471, new FakeHost({ sessions: [entry('a', 'Pay'), entry('b', 'Notes')] }));
  const lap = transport.addHost('lap', 47471, new FakeHost({ sessions: [entry('c', 'Plan')] }));
  const store = await MachineStore.load(new MemoryStorage());
  const boxId = (await store.add({ name: 'Workstation', address: 'box' })).id;
  const lapId = (await store.add({ name: 'Laptop', address: 'lap' })).id;
  const clock = new FakeClock();
  const fleet = new Fleet({ store, transport, clock });
  const letters = new Letters(clock);
  const off = letters.follow(fleet);
  stop = () => {
    off();
    fleet.stop();
  };
  const conn = (host: string) => transport.connections.filter((one) => one.host === host).at(-1)!;
  const push = (host: string, id: string, ...messages: RelayMessage[]) => {
    const from = host === 'box' ? box : lap;
    conn(host).deliver({ type: 'sessions', sessions: from.sessions.map((one) => (one.id === id ? { ...one, messages } : one)) });
  };
  const start = async () => {
    fleet.start();
    await pump();
  };
  return { box, lap, clock, fleet, letters, start, push, key: (host: string, id: string) => tabKey(host === 'box' ? boxId : lapId, id) };
}

describe('what the sessions tell, as their machines push it', () => {
  it('goes from one to the other, each by its own session, also on another machine', async () => {
    const { start, push, letters, key } = await world();
    await start();
    letters.watch(true);
    letters.look(() => true);
    push('box', 'a', letter());
    expect(letters.snapshot().latest?.message).toMatchObject({ from: { at: 'session', key: key('box', 'a') }, to: { at: 'session', key: key('box', 'b') }, names: ['Pay', 'Notes'], kind: 'message', text: 'Hi' });
    push('box', 'a', letter({ id: 'm2', to: { session: 'pi-c' } }));
    expect(letters.snapshot().latest?.message.to).toEqual({ at: 'session', key: key('lap', 'c') });
    push('box', 'a', letter({ id: 'm3', to: { session: 'gone', name: 'Api' } }));
    expect(letters.snapshot().latest?.message).toMatchObject({ to: { at: 'away' }, names: ['Pay', 'Api'] });
    expect(letters.snapshot().lights.length).toBeGreaterThan(0);
  });

  it('is told once when both ends tell it, and once per subagent of each session', async () => {
    const { start, push, letters } = await world();
    await start();
    push('box', 'a', letter());
    push('box', 'b', letter({ from: { session: 'pi-a' }, to: {} }));
    expect(letters.snapshot().written).toHaveLength(1);
    const result = { id: 't1', from: { subagent: 't1', name: 'Reader' }, to: {}, said: 'result', text: 'Done' };
    push('box', 'a', result);
    push('box', 'a', result);
    push('lap', 'c', result);
    expect(letters.snapshot().written).toHaveLength(3);
  });

  it('is never told again, however much another machine told meanwhile', async () => {
    const { start, push, letters } = await world();
    await start();
    const linked = letter({ id: 'l1', to: { linked: true, name: 'Api · far' }, text: 'Linked' });
    push('box', 'a', letter({ text: 'Old' }), linked);
    for (let i = 0; i < 17; i++) push('lap', 'c', ...Array.from({ length: 8 }, (_, j) => letter({ id: `c${i}-${j}`, to: j % 2 ? { linked: true, name: 'Api · far' } : { session: 'pi-c' }, text: `${i}-${j}` })));
    expect(letters.snapshot().latest?.message.text).toBe('16-7');
    push('box', 'a', letter({ text: 'Old' }), linked);
    expect(letters.snapshot().latest?.message.text).toBe('16-7');
  });

  it('is whole between linked machines when both ends told it', async () => {
    const { start, push, letters, key } = await world();
    await start();
    push('box', 'a', letter({ to: { linked: true, name: 'Plan · laptop' } }));
    push('lap', 'c', letter({ from: { linked: true, name: 'Pay · box' }, to: {} }));
    expect(letters.snapshot().written.map(({ message }) => [message.from, message.to])).toEqual([[{ at: 'session', key: key('box', 'a') }, { at: 'session', key: key('lap', 'c') }]]);
  });

  it('has nothing new in the first list, nor in the first after a reconnection', async () => {
    const { box, clock, start, push, letters } = await world();
    letters.watch(true);
    letters.look(() => true);
    box.sessions = box.sessions.map((one) => (one.id === 'a' ? ({ ...one, messages: [letter()] } as SessionEntry) : one));
    await start();
    expect(letters.snapshot()).toMatchObject({ lights: [], before: null });
    expect(letters.snapshot().written).toHaveLength(1);
    box.sessions = box.sessions.map((one) => (one.id === 'a' ? ({ ...one, messages: [letter({ id: 'm2' })] } as SessionEntry) : one));
    box.dropAll();
    clock.advance(5000);
    await pump();
    expect(letters.snapshot().lights).toEqual([]);
    expect(letters.snapshot().written).toHaveLength(2);
    push('box', 'a', letter({ id: 'm3' }));
    expect(letters.snapshot().lights).toHaveLength(1);
  });

  it('has no control or direction characters and is one line', async () => {
    const { start, push, letters } = await world();
    await start();
    push('box', 'a', letter({ text: 'De\u202elete\nit\u0007', to: { session: 'gone', name: 'A\u202epi' } }));
    expect(letters.snapshot().latest?.message).toMatchObject({ text: 'Delete it', names: ['Pay', 'Api'] });
  });

  it('moves on by itself, asking for no time once nothing is left', async () => {
    const { clock, start, push, letters } = await world();
    await start();
    letters.watch(true);
    letters.look(() => true);
    const before = clock.pending;
    push('box', 'a', letter());
    expect(clock.pending).toBe(before + 1);
    clock.advance(2700);
    expect(letters.snapshot().lights).toMatchObject([{ leaving: true }]);
    clock.advance(220);
    expect(letters.snapshot().lights).toEqual([]);
    expect(clock.pending).toBe(before);
  });

  it('lights nothing while the map isn’t seen, nor after', async () => {
    const { clock, start, push, letters } = await world();
    await start();
    letters.look(() => true);
    const before = clock.pending;
    push('box', 'a', letter());
    letters.watch(true);
    expect(letters.snapshot()).toMatchObject({ lights: [], gone: [], before: null });
    push('box', 'a', letter({ id: 'm2' }));
    expect(letters.snapshot().lights).toHaveLength(1);
    letters.watch(false);
    expect(letters.snapshot().lights).toEqual([]);
    expect(clock.pending).toBe(before);
  });
});

describe('the map’s lights and the button’s flash', () => {
  const both = async ({ map = false, bar = false, under = false } = {}) => {
    const env = await world();
    await env.start();
    env.letters.look(() => true);
    env.letters.watch(map, under);
    env.letters.flashes.watch(bar);
    const idle = env.clock.pending;
    const lit = () => env.letters.snapshot().lights.map(({ message }) => message.text);
    const flash = () => env.letters.flashes.snapshot()?.message.text ?? null;
    const asks = () => env.clock.pending - idle;
    return { ...env, lit, flash, asks, to: { key: env.key('box', 'b'), title: 'Notes' } };
  };

  it.each([
    ['the Center and the bar in sight', { map: true, bar: true }, ['Hi'], 'Hi'],
    ['the bar over a chat', { map: false, bar: true }, [], 'Hi'],
    ['the bar covered', { map: true, bar: false }, ['Hi'], null],
    ['neither in sight', { map: false, bar: false }, [], null],
  ])('are each its own with %s, and the message is written once', async (_where, seen, lights, flashes) => {
    const { push, letters, clock, lit, flash, asks } = await both(seen);
    push('box', 'a', letter());
    push('box', 'b', letter({ from: { session: 'pi-a' }, to: {} }));
    expect([lit(), flash()]).toEqual([lights, flashes]);
    expect(letters.snapshot().written).toHaveLength(1);
    expect(asks()).toBe(Number(seen.map) + Number(seen.bar));
    clock.advance(10_000);
    expect([lit(), flash(), asks()]).toEqual([[], null, 0]);
  });

  it('start as the light arrives and end 600 ms later, once for each message', async () => {
    const { push, letters, clock, flash } = await both({ bar: true });
    const seen: (string | null)[] = [];
    letters.flashes.subscribe(() => seen.push(flash()));
    push('box', 'a', letter());
    expect(letters.flashes.arrivesIn(letters.flashes.snapshot()!)).toBe(420);
    clock.advance(1019);
    expect(flash()).toBe('Hi');
    clock.advance(1);
    expect(flash()).toBeNull();
    push('box', 'a', letter());
    clock.advance(10_000);
    expect(seen).toEqual(['Hi', null]);
  });

  it('are one at a time on the button: of those that come during one, the last goes next', async () => {
    const { push, clock, flash, lit } = await both({ map: true, bar: true });
    push('box', 'a', letter({ text: 'One' }));
    push('box', 'b', letter({ id: 'm2', to: { session: 'pi-c' }, text: 'Two' }));
    push('lap', 'c', letter({ id: 'm3', to: { session: 'pi-a' }, text: 'Three' }));
    expect(lit()).toEqual(['One', 'Two', 'Three']);
    expect(flash()).toBe('One');
    clock.advance(1020);
    expect(flash()).toBe('Three');
    clock.advance(600);
    expect(flash()).toBeNull();
  });

  it('go on for one when the other goes out of sight, and leave nothing to show after', async () => {
    const { push, letters, lit, flash, asks } = await both({ map: true, bar: true });
    push('box', 'a', letter());
    letters.watch(false);
    expect([lit(), flash(), asks()]).toEqual([[], 'Hi', 1]);
    letters.watch(true);
    push('box', 'a', letter({ id: 'm2', to: { session: 'pi-c' }, text: 'Two' }));
    letters.flashes.watch(false);
    expect([lit(), flash(), asks()]).toEqual([['Two'], null, 1]);
    letters.flashes.watch(true);
    expect([lit(), flash()]).toEqual([['Two'], null]);
    letters.watch(false);
    letters.flashes.watch(false);
    expect(asks()).toBe(0);
  });

  it('have nothing of the first list, nor of the first after a reconnection', async () => {
    const { box, clock, start, push, letters } = await world();
    const has = (id: string) => void (box.sessions = box.sessions.map((one) => (one.id === 'a' ? ({ ...one, messages: [letter({ id })] } as SessionEntry) : one)));
    const shown = () => [letters.snapshot().lights.length, letters.flashes.snapshot()?.id ?? null];
    letters.look(() => true);
    letters.watch(true);
    letters.flashes.watch(true);
    has('m1');
    await start();
    expect(shown()).toEqual([0, null]);
    has('m2');
    box.dropAll();
    clock.advance(5000);
    await pump();
    expect(letters.snapshot().written).toHaveLength(2);
    expect(shown()).toEqual([0, null]);
    push('box', 'a', letter({ id: 'm3' }));
    expect(shown()).toEqual([1, letters.snapshot().latest!.id]);
  });

  it('wait for the sheet to close on the map only: the button, covered by it, flashes nothing of then', async () => {
    const { letters, lit, flash, asks, to } = await both({ under: true });
    letters.wrote(to, 'Mine');
    expect([lit(), flash(), asks()]).toEqual([[], null, 0]);
    letters.watch(true);
    letters.flashes.watch(true);
    expect([lit(), flash()]).toEqual([['Mine'], null]);
  });

  it('have what the person writes in sight once, though the machine says it too', async () => {
    const { letters, push, clock, lit, flash, to } = await both({ map: true, bar: true });
    letters.wrote(to, 'Go on');
    expect([lit(), flash()]).toEqual([['Go on'], 'Go on']);
    clock.advance(1020);
    push('box', 'b', { from: { you: true }, to: {}, said: 'message', text: 'Go on' });
    expect([lit(), flash()]).toEqual([['Go on'], null]);
  });

  it('have one between linked machines when both ends told it', async () => {
    const { push, lit, flash } = await both({ map: true, bar: true });
    push('box', 'a', letter({ to: { linked: true, name: 'Plan · laptop' } }));
    expect([lit(), flash()]).toEqual([[], null]);
    push('lap', 'c', letter({ from: { linked: true, name: 'Pay · box' }, to: {} }));
    expect([lit(), flash()]).toEqual([['Hi'], 'Hi']);
  });
});

describe('what the person writes from here', () => {
  it('is told once, whichever comes first: the machine’s word of it or ours', async () => {
    const { start, push, letters, key } = await world();
    await start();
    const to = { key: key('box', 'a'), title: 'Pay' };
    const echo = { from: { you: true }, to: {}, said: 'message', text: 'Go on' };
    letters.wrote(to, 'Go on');
    push('box', 'a', echo);
    expect(letters.snapshot().written).toHaveLength(1);
    push('box', 'a', echo);
    letters.wrote(to, 'Go\non');
    expect(letters.snapshot().written).toHaveLength(2);
    expect(letters.snapshot().latest?.message).toMatchObject({ from: { at: 'you' }, to: { at: 'session', key: to.key }, text: 'Go on' });
  });

  it('is told again when it is written again, on a machine that says nothing of it', async () => {
    const { clock, start, letters, key } = await world();
    await start();
    const to = { key: key('box', 'a'), title: 'Pay' };
    letters.wrote(to, 'Yes');
    clock.advance(1000);
    letters.wrote(to, 'Yes');
    expect(letters.snapshot().written).toHaveLength(2);
  });

  it('is what was written, though more than that went about a subagent', async () => {
    const { start, push, letters, key } = await world();
    await start();
    letters.wrote({ key: key('box', 'a'), title: 'Pay' }, 'Stop', 'About Reader: Stop');
    push('box', 'a', { from: { you: true }, to: {}, said: 'message', text: 'About Reader: Stop' });
    expect(letters.snapshot().written.map(({ message }) => message.text)).toEqual(['Stop']);
  });

  describe('while a sheet covers the map', () => {
    const covered = async () => {
      const env = await world();
      await env.start();
      env.letters.look(() => true);
      env.letters.watch(false, true);
      return { ...env, to: { key: env.key('box', 'b'), title: 'Notes' } };
    };
    const lit = (letters: Letters) => letters.snapshot().lights.map(({ message }) => message.text);

    it('is lit as the sheet closes, once, and what the sessions said meanwhile isn’t', async () => {
      const { letters, push, clock, to } = await covered();
      push('box', 'a', letter({ text: 'Theirs' }));
      letters.wrote(to, 'Mine');
      expect(lit(letters)).toEqual([]);
      expect(letters.snapshot().latest?.message.text).toBe('Mine');
      clock.advance(60_000);
      letters.watch(true);
      expect(lit(letters)).toEqual(['Mine']);
      expect(letters.snapshot().written).toHaveLength(2);
      letters.watch(false, true);
      letters.watch(true);
      expect(lit(letters)).toEqual([]);
    });

    it('is lit also when the machine’s word of it came first, but not what was written elsewhere', async () => {
      const { letters, push, to } = await covered();
      const echo = (text: string) => ({ from: { you: true }, to: {}, said: 'message', text });
      push('box', 'b', echo('Go on'), echo('From the desktop'));
      letters.wrote(to, 'Go on');
      letters.watch(true);
      expect(lit(letters)).toEqual(['Go on']);
      expect(letters.snapshot().written).toHaveLength(2);
    });

    it('is lit for each one who got something, and never once the Command center was left', async () => {
      const { letters, key, to } = await covered();
      letters.wrote(to, 'One');
      letters.wrote({ key: key('box', 'a'), title: 'Pay' }, 'Two');
      letters.watch(true);
      expect(lit(letters)).toEqual(['One', 'Two']);
      letters.watch(false, true);
      letters.wrote(to, 'Three');
      letters.watch(false);
      letters.watch(true);
      expect(lit(letters)).toEqual([]);
    });
  });
});
