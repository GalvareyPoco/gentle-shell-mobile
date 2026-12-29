import { act, renderHook } from '@testing-library/react-native';

import { keyOf, type TabRef, type TabsState } from '../../state/tabs';
import { backStep, rememberShown, tabToGoBackTo } from '../back';
import { useShellBack, type BackActions, type BackInput } from '../backStack';
import { fakeBack } from '../../testing/shell/testBack';

const tab = (id: string): TabRef => ({ machineId: 'box', sessionId: id, title: id });
const A = tab('a');
const B = tab('b');
const C = tab('c');
const tabs = (active: TabRef | null, all = [A, B, C]): TabsState => ({ tabs: all, active: active && keyOf(active) });

const nothing: BackInput = { tabs: tabs(A), page: false, overlay: false, terminal: false, card: false, drawer: false };

function actions() {
  const ran: string[] = [];
  const run: BackActions = {
    page: () => ran.push('page'),
    overlay: () => ran.push('overlay'),
    terminal: () => ran.push('terminal'),
    card: () => ran.push('card'),
    drawer: () => ran.push('drawer'),
    activate: (key) => ran.push(`tab ${key}`),
    home: () => ran.push('home'),
  };
  return { ran, run };
}

let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(() => back.restore());

async function mount(input: BackInput) {
  const { ran, run } = actions();
  const hook = await renderHook((p: BackInput) => useShellBack(p, run), { initialProps: input });
  return { ran, ...hook };
}

describe('useShellBack', () => {
  it('listens once while mounted; from the first tab with nothing open Back is not the shell’s', async () => {
    const { ran, rerender, unmount, result } = await mount(nothing);
    await rerender({ ...nothing, drawer: true });
    await rerender(nothing);
    expect(back.count()).toBe(1);
    expect(back.press()).toBe(false);
    expect(result.current()).toBe(false);
    expect(ran).toEqual([]);
    await unmount();
    expect(back.count()).toBe(0);
  });

  it('passes while a stack screen is on top, whatever shows', async () => {
    const { ran } = await mount({ ...nothing, isFocused: () => false, overlay: true, drawer: true });
    expect(back.press()).toBe(false);
    expect(ran).toEqual([]);
  });

  it('runs the one step the rule picks, in its order', async () => {
    const all: BackInput = { ...nothing, tabs: tabs(B), page: true, overlay: true, terminal: true, card: true, drawer: true };
    const { ran, rerender } = await mount(all);
    const steps: BackInput[] = [
      all,
      { ...all, page: false },
      { ...all, page: false, overlay: false },
      { ...all, page: false, overlay: false, terminal: false },
      { ...all, page: false, overlay: false, terminal: false, card: false },
    ];
    for (const s of steps) {
      await rerender(s);
      await act(async () => expect(back.press()).toBe(true));
    }
    expect(ran).toEqual(['page', 'overlay', 'terminal', 'card', 'drawer']);
  });

  it('reads what was last committed: an action changed since mount runs', async () => {
    const first = actions();
    const later = actions();
    const hook = await renderHook((p: { run: BackActions }) => useShellBack({ ...nothing, overlay: true }, p.run), { initialProps: { run: first.run } });
    await hook.rerender({ run: later.run });
    expect(back.press()).toBe(true);
    expect(first.ran).toEqual([]);
    expect(later.ran).toEqual(['overlay']);
  });

  it('goes back through the tabs shown, newest first, skipping closed ones, then to the first tab', async () => {
    const { ran, rerender } = await mount(nothing);
    await rerender({ ...nothing, tabs: tabs(B) });
    await rerender({ ...nothing, tabs: tabs(C) });
    await act(async () => expect(back.press()).toBe(true));
    expect(ran).toEqual([`tab ${keyOf(B)}`]);
    await rerender({ ...nothing, tabs: tabs(B) });
    await rerender({ ...nothing, tabs: tabs(C, [A, C]) });
    await act(async () => expect(back.press()).toBe(true));
    expect(ran).toEqual([`tab ${keyOf(B)}`, `tab ${keyOf(A)}`]);
  });

  it('a step back cuts the history after the tab it went to: Back again does not return to the tab it left', async () => {
    const { ran, rerender } = await mount(nothing);
    await rerender({ ...nothing, tabs: tabs(B) });
    await rerender({ ...nothing, tabs: tabs(C) });
    await act(async () => expect(back.press()).toBe(true));
    await rerender({ ...nothing, tabs: tabs(B) });
    await act(async () => expect(back.press()).toBe(true));
    expect(ran).toEqual([`tab ${keyOf(B)}`, `tab ${keyOf(A)}`]);
  });

  it('the new-session form with no tab to go back to goes to the home; the home itself is not the shell’s', async () => {
    const none = { ...nothing, tabs: tabs(null, []) };
    const { ran, rerender } = await mount({ ...none, form: true });
    await act(async () => expect(back.press()).toBe(true));
    expect(ran).toEqual(['home']);
    await rerender(none);
    expect(back.press()).toBe(false);
    expect(ran).toEqual(['home']);
  });

  it('the new tab goes back to the tab shown before it', async () => {
    const { ran, rerender } = await mount({ ...nothing, tabs: tabs(B) });
    await rerender({ ...nothing, tabs: tabs(null) });
    await act(async () => expect(back.press()).toBe(true));
    expect(ran).toEqual([`tab ${keyOf(B)}`]);
  });
});

const idle = { page: false, overlay: false, drawer: false, focused: true, tab: undefined };

describe('the rule, in order', () => {
  it('goes back a page of an overlay first, then closes the overlay, then a drawer, then goes to the previous tab, else leaves', () => {
    expect(backStep({ ...idle, page: true, overlay: true, drawer: true, tab: 'a' })).toBe('page');
    expect(backStep({ ...idle, overlay: true, drawer: true, tab: 'a' })).toBe('overlay');
    expect(backStep({ ...idle, drawer: true, tab: 'a' })).toBe('drawer');
    expect(backStep({ ...idle, tab: 'a' })).toBe('tab');
    expect(backStep({ ...idle, tab: null })).toBe('tab');
    expect(backStep(idle)).toBe('leave');
  });

  it('closes a floating browser card after an overlay and before a drawer', () => {
    expect(backStep({ ...idle, overlay: true, card: true, drawer: true, tab: 'a' })).toBe('overlay');
    expect(backStep({ ...idle, card: true, drawer: true, tab: 'a' })).toBe('card');
    expect(backStep({ ...idle, card: false, drawer: true })).toBe('drawer');
    expect(backStep({ ...idle, card: true })).toBe('card');
  });

  it('leaves a pushed screen to the navigator: the shell handles nothing while it is not on top', () => {
    expect(backStep({ ...idle, focused: false, page: true, overlay: true, drawer: true, tab: 'a' })).toBe('pass');
  });
});

describe('the shown tabs’ history', () => {
  const shown = (keys: string[], active: string | null) => ({ tabs: keys.map((k) => ({ machineId: 'm', sessionId: k, title: k })), active: active && `m/${active}` });

  it('remembers each newly shown tab once, at most 20', () => {
    let h: (string | null)[] = [];
    for (const k of ['m/a', 'm/b', 'm/b', 'm/c']) h = rememberShown(h, k);
    expect(h).toEqual(['m/a', 'm/b', 'm/c']);
    for (let i = 0; i < 30; i++) h = rememberShown(h, `m/${i}`);
    expect(h).toHaveLength(20);
  });

  it('past 20 still knows whether the app started on the Command center, and never takes a visit to it for that', () => {
    const after = (start: (string | null)[]) => Array.from({ length: 30 }, (_, i) => `m/${i % 2 ? 'a' : 'b'}`).reduce<(string | null)[]>(rememberShown, start);
    const started = after([null]);
    expect(started).toHaveLength(20);
    expect(started[0]).toBeNull();
    expect(tabToGoBackTo([null, 'm/a'], shown(['a', 'b'], 'a'))).toEqual({ key: null, history: [null] });
    expect(tabToGoBackTo(started, shown(['a'], 'a'))).toEqual({ key: null, history: [null] });
    for (let visits = ['m/a', null, 'm/b'] as (string | null)[], i = 0; i < 40; i++) {
      visits = rememberShown(visits, `m/${i}`);
      expect(visits[0]).not.toBeNull();
    }
  });

  it('past 20 keeps no two visits to the Command center in a row', () => {
    const walk = [null, 'm/a', null, ...Array.from({ length: 40 }, (_, i) => (i % 3 === 2 ? null : `m/${i % 3 ? 'a' : 'b'}`))];
    let history: (string | null)[] = [];
    for (const key of walk) {
      history = rememberShown(history, key);
      expect(history.length).toBeLessThanOrEqual(20);
      expect(history[0]).toBeNull();
      expect(history.some((shownThen, i) => i > 0 && shownThen === history[i - 1])).toBe(false);
    }
  });

  it('goes back to the tab shown before, skipping closed ones, and to the first tab when none is left', () => {
    const state = shown(['a', 'b', 'c'], 'c');
    expect(tabToGoBackTo(['m/a', 'm/b', 'm/c'], state)).toEqual({ key: 'm/b', history: ['m/a', 'm/b'] });
    expect(tabToGoBackTo(['m/a', 'm/gone', 'm/c'], state)).toEqual({ key: 'm/a', history: ['m/a'] });
    expect(tabToGoBackTo(['m/c'], state)).toEqual({ key: 'm/a', history: ['m/a'] });
    expect(tabToGoBackTo(['m/a', null, 'm/c'], state)).toEqual({ key: null, history: ['m/a', null] });
  });

  it('has nothing to go back to from the first tab, or from the new tab with no tab open', () => {
    expect(tabToGoBackTo(['m/c', 'm/a'], shown(['a', 'b', 'c'], 'a'))).toBeUndefined();
    expect(tabToGoBackTo([null], shown([], null))).toBeUndefined();
    expect(tabToGoBackTo(['m/b', null], shown(['a', 'b'], null))).toEqual({ key: 'm/b', history: ['m/b'] });
  });

  it('leaves from the Command center the app started on, and comes back to it from any tab, the first too', () => {
    expect(tabToGoBackTo([null], shown(['a', 'b'], null))).toBeUndefined();
    expect(tabToGoBackTo([null, 'm/b'], shown(['a', 'b'], 'b'))).toEqual({ key: null, history: [null] });
    expect(tabToGoBackTo([null, 'm/a'], shown(['a', 'b'], 'a'))).toEqual({ key: null, history: [null] });
    expect(tabToGoBackTo([null, 'm/b', 'm/a'], shown(['a', 'b'], 'a'))).toEqual({ key: 'm/b', history: [null, 'm/b'] });
  });
});
