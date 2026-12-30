import { ARRIVAL, SHOWN, Traffic, TRAVEL, WAITS, type Message, type Party } from '../live/traffic';

const session = (key: string): Party => ({ at: 'session', key });
const named = (party: Party): string => (party.at === 'session' ? party.key : party.at);
const message = (from: Party, to: Party, text = 'Hi', over: Partial<Message> = {}): Message => ({ from, to, names: [named(from), named(to)], kind: 'message', text, when: 0, ...over });
const says = (from: string, to: string, text = 'Hi') => message(session(from), session(to), text);
const AWAY: Party = { at: 'away' };
const SEEN = { seen: true };
const here = () => true;

const texts = (all: readonly { message: Message }[]) => all.map((one) => one.message.text);

function told(...messages: Message[]): Traffic {
  const traffic = new Traffic();
  for (const one of messages) traffic.tell(one, SEEN, 0);
  traffic.step(0, here);
  return traffic;
}

describe('a light', () => {
  it('leaves at once when both ends are on the map, is read until 2700 ms and gone 220 later', () => {
    const traffic = told(says('a', 'b'));
    expect(traffic.scene.lights).toMatchObject([{ since: 0, comes: TRAVEL, read: SHOWN, leaving: false }]);
    expect(traffic.due(0)).toBe(SHOWN);
    traffic.step(SHOWN, here);
    expect(traffic.scene.lights).toMatchObject([{ leaving: true }]);
    expect(traffic.due(SHOWN)).toBe(ARRIVAL);
    traffic.step(SHOWN + ARRIVAL, here);
    expect(traffic.scene.lights).toEqual([]);
    expect(traffic.due(SHOWN + ARRIVAL)).toBeNull();
  });

  it('waits for who gets it to be on the map, 2000 ms at most, and then is only written', () => {
    const traffic = new Traffic();
    traffic.tell(says('a', 'b'), SEEN, 0);
    traffic.step(0, () => false);
    expect(traffic.scene.lights).toEqual([]);
    traffic.step(WAITS - 1, here);
    expect(traffic.scene.lights).toMatchObject([{ since: WAITS - 1 }]);
    const late = new Traffic();
    late.tell(says('a', 'b', 'Late'), SEEN, 0);
    late.step(WAITS, here);
    expect(late.scene.lights).toEqual([]);
    expect(late.scene.latest?.message.text).toBe('Late');
    expect(texts(late.scene.ties)).toEqual(['Late']);
  });

  it('goes with three more at most, the fifth when one arrived and its flash is over', () => {
    const traffic = told(...['b', 'c', 'd', 'e', 'f'].map((to) => says('a', to, to)));
    expect(texts(traffic.scene.lights)).toEqual(['b', 'c', 'd', 'e']);
    traffic.step(ARRIVAL, here);
    expect(traffic.due(ARRIVAL)).toBe(TRAVEL);
    traffic.step(TRAVEL + ARRIVAL, here);
    expect(texts(traffic.scene.lights)).toEqual(['b', 'c', 'd', 'e', 'f']);
  });

  it('takes turns with the others of its line, either way, and a third the same way joins the second', () => {
    const traffic = told(says('a', 'b', 'One'), says('a', 'b', 'Two'), says('a', 'b', 'Three'));
    expect(texts(traffic.scene.lights)).toEqual(['One']);
    traffic.step(TRAVEL + ARRIVAL, here);
    expect(traffic.scene.lights.at(-1)).toMatchObject({ message: { text: 'Three' }, count: 2 });
    const back = told(says('a', 'b', 'One'), says('b', 'a', 'Two'), says('a', 'b', 'Three'));
    back.step(TRAVEL + ARRIVAL, here);
    expect(back.scene.lights.at(-1)).toMatchObject({ message: { text: 'Two' }, count: 1 });
  });

  it('takes the place of the note that is there as it arrives, without coming in again', () => {
    const traffic = told(says('a', 'b', 'One'));
    traffic.tell(says('c', 'b', 'Two'), SEEN, 1000);
    traffic.step(1000, here);
    expect(traffic.scene.lights).toMatchObject([{ read: SHOWN }, { since: 1000, comes: TRAVEL, read: 1000 + SHOWN }]);
    traffic.step(1000 + ARRIVAL, here);
    expect(traffic.due(1000 + ARRIVAL)).toBe(TRAVEL - ARRIVAL);
    traffic.step(1000 + TRAVEL, here);
    expect(texts(traffic.scene.lights)).toEqual(['Two']);
  });

  it('keeps the note that is there until the next arrives', () => {
    const traffic = told(says('a', 'b', 'One'));
    traffic.tell(says('c', 'b', 'Two'), SEEN, SHOWN - 100);
    traffic.step(SHOWN - 100, here);
    expect(traffic.scene.lights[0].read).toBe(SHOWN - 100 + TRAVEL);
  });
});

describe('an arrow', () => {
  it('stays between two sessions, and writing again the same way moves only its words', () => {
    const traffic = told(says('a', 'b', 'One'));
    const [first] = traffic.scene.ties;
    traffic.tell(says('a', 'b', 'Two'), SEEN, 5000);
    expect(traffic.scene.ties).toEqual([{ ...first, message: says('a', 'b', 'Two') }]);
    expect(traffic.scene.gone).toEqual([]);
  });

  it('goes as its opposite comes when the other answers, in the place it had', () => {
    const traffic = told(says('a', 'b', 'One'), says('c', 'd', 'Other'));
    const [first] = traffic.scene.ties;
    traffic.tell(says('b', 'a', 'Back'), SEEN, 5000);
    expect(traffic.scene.gone).toEqual([{ ...first, since: 5000 }]);
    expect(traffic.scene.ties.at(-1)).toMatchObject({ message: { text: 'Back' }, since: 5000, joined: first.joined });
    traffic.step(5000 + ARRIVAL, here);
    expect(traffic.scene.gone).toEqual([]);
  });

  it('is of the last six pairs, but for one whose light is still to arrive', () => {
    const traffic = told(...['b', 'c', 'd', 'e', 'f', 'g', 'h'].map((to) => says('a', to, to)));
    expect(texts(traffic.scene.ties)).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h']);
    traffic.step(TRAVEL + ARRIVAL, here);
    expect(texts(traffic.scene.ties)).toHaveLength(6);
    expect(texts(traffic.scene.gone)).toEqual(['b']);
  });

  it('isn’t drawn for what the person or a subagent says', () => {
    const worker: Party = { at: 'agent', key: 'a', id: 'x' };
    const traffic = told(message({ at: 'you' }, session('a')), message(worker, session('a')), message(session('a'), worker));
    expect(traffic.scene.ties).toEqual([]);
    expect(traffic.scene.written).toHaveLength(3);
  });
});

describe('what two ends tell', () => {
  it('is one message when both know it by the same id', () => {
    const traffic = new Traffic();
    traffic.tell(says('a', 'b'), { ...SEEN, id: 'm1' }, 0);
    traffic.tell(says('a', 'b'), { ...SEEN, id: 'm1' }, 1);
    expect(traffic.scene.written).toHaveLength(1);
  });

  it('is whole between two linked machines once both told it, in any order', () => {
    const sent = message(session('a'), AWAY, 'Hi', { names: ['a', 'B · box'] });
    const got = message(AWAY, session('b'), 'Hi', { names: ['A · this', 'b'] });
    for (const [first, second] of [
      [sent, got],
      [got, sent],
    ]) {
      const traffic = new Traffic();
      traffic.tellEnd(first, { ...SEEN, id: 'm1' }, 0);
      traffic.tellEnd(first, { ...SEEN, id: 'm1' }, 0);
      traffic.step(0, here);
      expect(traffic.scene.lights).toEqual([]);
      expect(traffic.scene.ties).toHaveLength(1);
      traffic.tellEnd(second, { ...SEEN, id: 'm1' }, 10);
      traffic.step(10, here);
      const whole = message(session('a'), session('b'), 'Hi', { names: ['a', 'b'] });
      expect(traffic.scene.ties.map((tie) => tie.message)).toEqual([whole]);
      expect(traffic.scene.lights.map((light) => light.message)).toEqual([whole]);
      expect(traffic.scene.written.map((one) => one.message)).toEqual([whole]);
    }
  });
});

describe('the last message', () => {
  it('takes the place of the one before in 220 ms', () => {
    const traffic = told(says('a', 'b', 'One'));
    expect(traffic.scene.before).toBeNull();
    traffic.tell(says('c', 'd', 'Two'), SEEN, 5000);
    expect([traffic.scene.latest?.message.text, traffic.scene.before?.message.text, traffic.scene.told]).toEqual(['Two', 'One', 5000]);
    traffic.step(5000 + ARRIVAL, here);
    expect(traffic.scene.before).toBeNull();
  });

  it('is of the last 64, all of them kept to be read', () => {
    const traffic = told(...Array.from({ length: 70 }, (_, i) => says('a', 'b', `${i}`)));
    expect(texts(traffic.scene.written)).toHaveLength(64);
    expect(traffic.scene.written.at(-1)?.message.text).toBe('69');
  });
});

describe('while nobody sees the map', () => {
  it('is only written, with nothing left to move when it is seen', () => {
    const traffic = new Traffic();
    traffic.tell(says('a', 'b', 'One'), { seen: false }, 1000);
    traffic.tell(says('b', 'a', 'Two'), { seen: false }, 1000);
    traffic.step(1000, here);
    expect(traffic.scene).toMatchObject({ lights: [], gone: [], before: null, told: 1000 - ARRIVAL });
    expect(traffic.scene.ties).toMatchObject([{ message: { text: 'Two' }, since: 1000 - ARRIVAL }]);
    expect(traffic.due(1000)).toBeNull();
  });

  it('drops what was going and what waited', () => {
    const traffic = told(says('a', 'b', 'One'), says('b', 'a', 'Two'));
    traffic.unseen(100);
    expect(traffic.scene).toMatchObject({ lights: [], gone: [], before: null });
    expect(traffic.scene.ties[0].since).toBe(100 - ARRIVAL);
    traffic.step(700, here);
    expect(traffic.scene.lights).toEqual([]);
    expect(traffic.due(700)).toBeNull();
  });
});
