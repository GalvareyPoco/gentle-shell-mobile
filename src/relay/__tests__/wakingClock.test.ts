import { FakeClock } from '../../testing/fakeClock';
import { FakeHost, FakeTransport } from '../fakeTransport';
import { RelayClient, RETRY_MS } from '../client';
import { WakingClock } from '../wakingClock';

class PausedClock extends FakeClock {
  private slept = 0;
  now(): number {
    return super.now() + this.slept;
  }
  sleep(ms: number): void {
    this.slept += ms;
  }
}

function setup() {
  const base = new PausedClock();
  const clock = new WakingClock(base);
  const wakes: number[] = [];
  const ran: string[] = [];
  return { base, clock, wakes, ran, keep: () => clock.keep((ms) => wakes.push(ms)), timer: (name: string, ms: number) => clock.setTimeout(() => ran.push(name), ms) };
}

it('is the ordinary clock while nobody keeps it: no wake is asked for', () => {
  const t = setup();
  t.timer('a', 10);
  const b = t.timer('b', 20);
  t.clock.clearTimeout(b);
  t.base.advance(30);
  expect(t.ran).toEqual(['a']);
  expect(t.wakes).toEqual([]);
  expect(t.base.pending).toBe(0);
});

it('kept, runs what is due when woken though the ordinary timers stand still, once each, and asks for the next one', () => {
  const t = setup();
  t.timer('late', 500);
  t.timer('soon', 100);
  t.keep();
  expect(t.wakes).toEqual([100]);
  t.base.sleep(100);
  t.clock.woken();
  expect(t.ran).toEqual(['soon']);
  expect(t.wakes).toEqual([100, 400]);
  t.base.sleep(400);
  t.clock.woken();
  expect(t.ran).toEqual(['soon', 'late']);
  t.base.advance(10_000);
  expect(t.ran).toEqual(['soon', 'late']);
  expect(t.wakes).toEqual([100, 400]);
});

it('asks again only for a timer due before the wake already asked for', () => {
  const t = setup();
  t.keep();
  t.timer('a', 100);
  t.timer('b', 300);
  t.timer('c', 50);
  expect(t.wakes).toEqual([100, 50]);
});

it('woken before anything is due, runs nothing and asks for the rest', () => {
  const t = setup();
  t.keep();
  t.timer('a', 100);
  t.base.sleep(99);
  t.clock.woken();
  expect(t.ran).toEqual([]);
  expect(t.wakes).toEqual([100, 1]);
});

it('a timer cleared by another that ran in the same wake does not run', () => {
  const t = setup();
  t.keep();
  const handles: unknown[] = [];
  t.clock.setTimeout(() => t.clock.clearTimeout(handles[0]), 10);
  handles.push(t.timer('b', 20));
  t.base.sleep(30);
  t.clock.woken();
  expect(t.ran).toEqual([]);
});

it('let go, asks for no more wakes and the ordinary timers go on', () => {
  const t = setup();
  t.keep();
  t.clock.keep(null);
  t.timer('a', 5);
  expect(t.wakes).toEqual([]);
  t.base.advance(5);
  expect(t.ran).toEqual(['a']);
});

it('a connection lost while the app is paused is dialled again by the wakes alone', () => {
  const t = setup();
  t.keep();
  const transport = new FakeTransport({ schedule: (fn) => fn() });
  const client = new RelayClient({ transport, host: 'box', port: 47471, clock: t.clock });
  client.start();
  expect(client.state).toBe('unreachable');
  transport.addHost('box', 47471, new FakeHost({ sessions: [] }));
  expect(t.wakes).toEqual([RETRY_MS]);
  t.base.sleep(RETRY_MS);
  t.clock.woken();
  expect(client.state).toBe('connected');
  client.close();
});
