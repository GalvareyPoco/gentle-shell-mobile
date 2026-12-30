import { MemoryStorage } from '../../machines/store';
import { TABS_KEY, TabStore, activate, closeOthers, closeTab, openTab, pruneMachines, readTabs, tabKey, type TabsState } from '../tabs';

const a = { machineId: 'm1', sessionId: 's-a', title: 'Fix the form', cwd: '/home/me/shop' };
const b = { machineId: 'm1', sessionId: 's-b', title: 'Write notes' };
const c = { machineId: 'm2', sessionId: 's-c', title: 'Run tests' };

const three = (): TabsState => openTab(openTab(openTab({ tabs: [], active: null }, a), b), c);

describe('tabs', () => {
  it('opening a session adds its tab once and shows it', () => {
    const once = openTab({ tabs: [], active: null }, a);
    const twice = openTab(openTab(once, b), { ...a, title: '' });
    expect(twice.tabs.map((t) => t.sessionId)).toEqual(['s-a', 's-b']);
    expect(twice.active).toBe(tabKey('m1', 's-a'));
    expect(twice.tabs[0].title).toBe('Fix the form');
  });

  it('closing the shown tab shows the next one, else the one before, else the new tab', () => {
    let state = activate(three(), tabKey('m1', 's-b'));
    state = closeTab(state, tabKey('m1', 's-b'));
    expect(state.tabs.map((t) => t.sessionId)).toEqual(['s-a', 's-c']);
    expect(state.active).toBe(tabKey('m2', 's-c'));
    state = closeTab(state, tabKey('m2', 's-c'));
    expect(state.active).toBe(tabKey('m1', 's-a'));
    state = closeTab(state, tabKey('m1', 's-a'));
    expect(state).toEqual({ tabs: [], active: null });
  });

  it('closing a tab that is not shown keeps the shown one', () => {
    const state = closeTab(three(), tabKey('m1', 's-a'));
    expect(state.active).toBe(tabKey('m2', 's-c'));
  });

  it('close others keeps one tab and shows it', () => {
    const state = closeOthers(three(), tabKey('m1', 's-b'));
    expect(state).toEqual({ tabs: [b], active: tabKey('m1', 's-b') });
  });

  it('opens no tab when a machine goes away while none is shown', () => {
    const { tabs } = three();
    expect(pruneMachines({ tabs, active: null }, ['m1'])).toEqual({ tabs: [a, b], active: null });
  });

  it('drops the tabs of a removed machine', () => {
    const state = pruneMachines(three(), ['m1']);
    expect(state.tabs.map((t) => t.sessionId)).toEqual(['s-a', 's-b']);
    expect(state.active).toBe(tabKey('m1', 's-a'));
  });

  it('reads only well-formed saved tabs, each once', () => {
    const raw = JSON.stringify({ tabs: [a, { machineId: 1 }, a, b], active: 'nope' });
    expect(readTabs(raw)).toEqual({ tabs: [a, b], active: null });
    expect(readTabs('not json')).toEqual({ tabs: [], active: null });
  });

  it('the tabs and the shown one persist across a restart', async () => {
    const storage = new MemoryStorage();
    const first = await TabStore.load(storage);
    first.open(a);
    first.open(c);
    first.activate(tabKey('m1', 's-a'));
    await first.flush();
    expect(JSON.parse((await storage.getItem(TABS_KEY))!)).toMatchObject({ active: tabKey('m1', 's-a') });
    const again = await TabStore.load(storage);
    expect(again.snapshot()).toEqual({ tabs: [a, c], active: tabKey('m1', 's-a') });
  });
});
