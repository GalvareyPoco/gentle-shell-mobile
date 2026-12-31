import type { TimerHandle } from '../../relay/clock';
import { FakeClock } from '../../testing/fakeClock';
import { FLASH, Flashes } from '../live/flashes';
import { TRAVEL, type Message, type Party, type Written } from '../live/traffic';

const LEAST = 16;
const WHOLE = TRAVEL + FLASH.up + FLASH.down;

class EngineClock extends FakeClock {
  setTimeout(fn: () => void, ms: number): TimerHandle {
    return super.setTimeout(fn, Math.ceil(Math.max(1, ms) / LEAST) * LEAST);
  }
}

const session = (key: string): Party => ({ at: 'session', key });
let ids = 0;
const wrote = (from: string, to: string, text: string): Written => {
  const message: Message = { from: session(from), to: session(to), names: [from, to], kind: 'message', text, when: 0 };
  return { id: ++ids, message };
};
const apart = (n: number, text = `${n}`) => wrote(`from ${n}`, `to ${n}`, text);

function button(clock: FakeClock = new FakeClock()) {
  const flashes = new Flashes(clock);
  const seen: string[] = [];
  const text = () => flashes.snapshot()?.message.text ?? null;
  flashes.subscribe(() => {
    const now = text();
    if (now !== null) seen.push(now);
  });
  flashes.watch(true);
  return { clock, flashes, seen, text };
}

const clocks: [string, () => FakeClock][] = [
  ['an exact clock', () => new FakeClock()],
  ['the engine’s least timer', () => new EngineClock()],
];

describe.each(clocks)('several messages at once, by %s', (_which, clock) => {
  const lines: [string, () => Written[]][] = [
    ['two of two lines', () => [apart(1), apart(2)]],
    ['one line and another after', () => [wrote('a', 'b', '1'), wrote('a', 'b', '2'), wrote('c', 'd', '3')]],
    ['one line there and back', () => [wrote('a', 'b', '1'), wrote('b', 'a', '2'), wrote('a', 'b', '3')]],
    ['one line many times', () => Array.from({ length: 9 }, (_, i) => wrote('a', 'b', `${i + 1}`))],
    ['more lines than are lit at once', () => Array.from({ length: 9 }, (_, i) => apart(i + 1))],
    ['more than fit in the time a light waits', () => Array.from({ length: 30 }, (_, i) => apart(i + 1))],
    ['all to the same one', () => Array.from({ length: 6 }, (_, i) => wrote(`from ${i}`, 'b', `${i + 1}`))],
  ];

  it.each(lines)('flash the first, then the last, each once: %s', (_what, written) => {
    for (const together of [true, false]) {
      const { clock: time, flashes, seen, text } = button(clock());
      const news = written();
      if (together) flashes.hear(news);
      else for (const one of news) flashes.hear([one]);
      time.advance(10_000);
      expect(seen).toEqual(['1', `${news.length}`]);
      expect([text(), time.pending]).toEqual([null, 0]);
    }
  });

  it('go on so whenever the others come during the first', () => {
    for (let at = 0; at < WHOLE; at++) {
      const { clock: time, flashes, seen } = button(clock());
      flashes.hear([apart(1)]);
      time.advance(at);
      flashes.hear([apart(2), apart(3)]);
      time.advance(10_000);
      expect([at, seen]).toEqual([at, ['1', '3']]);
    }
  });

  it('lose none and repeat none around the end of a flash', () => {
    for (let at = WHOLE; at < WHOLE + 3 * LEAST; at++) {
      const { clock: time, flashes, seen } = button(clock());
      flashes.hear([apart(1), apart(2)]);
      time.advance(at);
      flashes.hear([apart(3)]);
      time.advance(10_000);
      expect([at, seen]).toEqual([at, ['1', '2', '3']]);
    }
  });
});

it('the millisecond a flash ends tells the same whichever comes first, its timer or a message', () => {
  const told = (first: 'timer' | 'message') => {
    const time = new FakeClock();
    let button2: ReturnType<typeof button> | null = null;
    const hears = () => void time.setTimeout(() => button2!.flashes.hear([apart(3)]), WHOLE);
    if (first === 'message') hears();
    button2 = button(time);
    button2.flashes.hear([apart(1), apart(2)]);
    if (first === 'timer') hears();
    time.advance(10_000);
    return button2.seen;
  };
  expect([told('timer'), told('message')]).toEqual([
    ['1', '2', '3'],
    ['1', '2', '3'],
  ]);
});

it('each flash is whole, and starts as its light would arrive', () => {
  const { clock, flashes, text } = button();
  flashes.hear([apart(1)]);
  expect(flashes.arrivesIn(flashes.snapshot()!)).toBe(TRAVEL);
  clock.advance(WHOLE - 100);
  flashes.hear([apart(2)]);
  clock.advance(99);
  expect(text()).toBe('1');
  clock.advance(1);
  expect([text(), flashes.arrivesIn(flashes.snapshot()!)]).toEqual(['2', TRAVEL - 100]);
  clock.advance(WHOLE - 101);
  expect(text()).toBe('2');
  clock.advance(1);
  expect(text()).toBeNull();
});

it('what waits is forgotten when the button is out of sight, and what comes then isn’t flashed after', () => {
  const { clock, flashes, seen, text } = button();
  flashes.hear([apart(1), apart(2)]);
  flashes.watch(false);
  flashes.hear([apart(3)]);
  expect([text(), clock.pending]).toEqual([null, 0]);
  flashes.watch(true);
  clock.advance(10_000);
  expect(seen).toEqual(['1']);
  flashes.hear([apart(4)]);
  expect(text()).toBe('4');
});
