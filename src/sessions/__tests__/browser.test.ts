import { DesktopLink } from '../../controls/desktopLink';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { SessionsBrowser } from '../browser';

const live: { stop(): void }[] = [];

async function setup(options: Parameters<typeof fakeRelay>[0] = {}) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }], ...options });
  const link = new DesktopLink(relay.client, 's1');
  live.push(link, { stop: () => relay.client.close() });
  const closed: string[] = [];
  const browser = new SessionsBrowser({ link, cwd: '/home/me/shop', machine: 'Workstation', onClose: () => closed.push('closed') });
  const desktop = (method: string) => relay.sent('desktop').map((m) => JSON.parse(String(m.payload))).filter((p) => p.method === method);
  await pump();
  return { ...relay, link, browser, closed, desktop };
}

afterEach(() => {
  for (const item of live.splice(0)) item.stop();
});

describe('SessionsBrowser', () => {
  it('lists this project’s page of 50, then All, and loads older pages by cursor', async () => {
    const t = await setup();
    t.host.desktop.savedSessions = Array.from({ length: 55 }, (_, i) => ({ id: `p${i}`, modified: 1000 - i, messageCount: 2, firstMessage: `m${i}`, project: 'shop', current: i === 0 }));
    void t.browser.load();
    await pump();
    expect(t.desktop('list_sessions')[0].params).toEqual({ scope: 'project', limit: 50 });
    expect(t.browser.state.entries).toHaveLength(50);
    expect(t.browser.state.nextCursor).toBe('page-50');
    void t.browser.load(true);
    await pump();
    expect(t.desktop('list_sessions')[1].params).toEqual({ scope: 'project', limit: 50, cursor: 'page-50' });
    expect(t.browser.state.entries).toHaveLength(55);
    expect(t.browser.state.nextCursor).toBeNull();
    t.browser.setScope('all');
    await pump();
    expect(t.desktop('list_sessions')[2].params).toEqual({ scope: 'all', limit: 50 });
    t.link.stop();
  });

  it('closes on the current session, sending nothing', async () => {
    const t = await setup();
    void t.browser.load();
    await pump();
    t.browser.open(t.browser.state.entries.find((e) => e.current)!);
    await pump();
    expect(t.closed).toEqual(['closed']);
    expect(t.desktop('switch_session')).toEqual([]);
    t.link.stop();
  });

  it('resumes another of this project by id in the same tab, re-reads the conversation and closes', async () => {
    const t = await setup();
    void t.browser.load();
    await pump();
    const attaches = t.sent('attach').length;
    t.browser.open(t.browser.state.entries.find((e) => e.id === 'ps-2')!);
    expect(t.browser.state.opening).toBe('ps-2');
    await pump();
    expect(t.desktop('switch_session').map((p) => p.params)).toEqual([{ id: 'ps-2' }]);
    expect(t.sent('detach').length).toBeGreaterThanOrEqual(1);
    expect(t.sent('attach').length).toBe(attaches + 1);
    expect(t.closed).toEqual(['closed']);
    t.link.stop();
  });

  it('in All, scopes a switch of this project’s session, and refuses another folder’s naming the machine', async () => {
    const t = await setup();
    t.browser.setScope('all');
    await pump();
    t.browser.open(t.browser.state.entries.find((e) => e.project === 'blog')!);
    await pump();
    expect(t.desktop('switch_session')).toEqual([]);
    expect(t.browser.state.error).toBe(
      "That conversation is another folder's on Workstation, so it can't be resumed in this tab, and it never opens on this computer. Resume it from a session of that folder on Workstation.",
    );
    t.browser.open(t.browser.state.entries.find((e) => e.id === 'ps-2')!);
    await pump();
    expect(t.desktop('switch_session').map((p) => p.params)).toEqual([{ id: 'ps-2', scope: 'project' }]);
    t.link.stop();
  });

  it('says an extension cancelled the switch, and stays open', async () => {
    const t = await setup();
    t.host.desktop.cancelSwitch = true;
    void t.browser.load();
    await pump();
    t.browser.open(t.browser.state.entries.find((e) => e.id === 'ps-2')!);
    await pump();
    expect(t.browser.state.error).toBe('An extension cancelled the switch; this tab keeps its session.');
    expect(t.browser.state.opening).toBeNull();
    expect(t.closed).toEqual([]);
    t.link.stop();
  });

  it('says the machine’s Gentle Shell does not list them when it refuses, and lists nothing', async () => {
    const t = await setup({ desktop: { refuse: ['list_sessions'] } });
    void t.browser.load();
    await pump();
    expect(t.browser.state.entries).toEqual([]);
    expect(t.browser.state.error).toBe(
      "Workstation's Gentle Shell doesn't list or resume its past conversations for this app, so they can't be shown here; this computer's are never shown for it. Update gentle-pi on Workstation, or run /resume in a terminal there.",
    );
    t.link.stop();
  });

  it('says the connection is down when the machine is gone', async () => {
    const t = await setup();
    t.host.reachable = false;
    t.host.dropAll();
    await pump();
    void t.browser.load();
    await pump();
    expect(t.browser.state.error).toBe("The connection to Workstation's session is down, so its past conversations can't be listed. Reload once the tab is back.");
    t.link.stop();
  });

  it('filters loaded sessions by name, first message or project, and opens the first match', async () => {
    const t = await setup();
    t.browser.setScope('all');
    await pump();
    t.browser.setQuery('RETRIES');
    expect(t.browser.visible().map((e) => e.id)).toEqual(['ps-2']);
    t.browser.openFirst();
    await pump();
    expect(t.desktop('switch_session').map((p) => p.params)).toEqual([{ id: 'ps-2', scope: 'project' }]);
    t.link.stop();
  });

  it('New session starts a fresh conversation in this tab (new_session) and closes', async () => {
    const t = await setup();
    void t.browser.newSession();
    await pump();
    expect(t.commands().map((c) => c.type)).toContain('new_session');
    expect(t.closed).toEqual(['closed']);
    t.link.stop();
  });
});
