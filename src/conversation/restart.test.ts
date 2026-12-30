import { RelayRequestError } from '../relay/client';
import { FakeClock } from '../testing/fakeClock';
import { PortRelay } from '../testing/portRelay';
import { ConversationSession } from './session';
import { confirmRequest, event, SESSION, snapshot, STATE, userMessage } from '../testing/conversation/testFixtures';

const FILE = '/home/me/.pi/agent/sessions/one.jsonl';
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const shot = (extra: Record<string, unknown> = {}, state: Record<string, unknown> = {}) => snapshot({ state: { ...STATE, sessionFile: FILE, ...state }, ...extra });

function live(first = shot()) {
  const relay = new PortRelay();
  relay.sessions = [{ id: SESSION, title: 'x', cwd: '/repo', state: 'idle' }];
  const conv = new ConversationSession({ relay, session: SESSION, clock: new FakeClock() });
  conv.start();
  relay.deliver(first);
  return { relay, conv };
}
const restarted = { type: 'detached', session: SESSION, reason: "the session's agent restarted" };
const settled = (promise: Promise<unknown>) => {
  const seen = { done: false, error: '' };
  promise.then(
    () => (seen.done = true),
    (error: Error) => Object.assign(seen, { done: true, error: error.message }),
  );
  return seen;
};

describe('/reload (relay.rs restart_if_idle)', () => {
  it('asks for the folder and conversation the session has', () => {
    const { relay, conv } = live();
    settled(conv.restart());
    expect(relay.restarts.map(({ session, cwd, resume }) => ({ session, cwd, resume }))).toEqual([{ session: SESSION, cwd: '/repo', resume: FILE }]);
  });

  it('is done only when the machine confirms it and the new conversation shows', async () => {
    const { relay, conv } = live();
    const seen = settled(conv.restart());
    relay.deliver(restarted);
    await flush();
    expect(seen.done).toBe(false);
    relay.restarts[0].answer.resolve();
    await flush();
    expect(seen.done).toBe(false);
    relay.deliver(shot({ messages: [userMessage('fresh')] }));
    await flush();
    expect(seen).toEqual({ done: true, error: '' });
    expect(conv.view.restarting).toBe(false);
  });

  it('sends nothing until the new conversation shows: prompts, commands, answers and forms', async () => {
    const { relay, conv } = live();
    settled(conv.restart());
    expect(conv.view.restarting).toBe(true);
    const held = 'This session is changing its conversation. Try again once it shows.';
    const refuse = async () => {
      await expect(conv.send('hello')).rejects.toThrow(held);
      await expect(conv.command({ type: 'abort' })).rejects.toThrow(held);
      await expect(conv.answer('q', { confirmed: true })).rejects.toThrow(held);
      await expect(conv.desktopRequest('get_review_mode')).rejects.toThrow(held);
      await expect(conv.runExtensionCommand('/gentle-ui:event {}')).rejects.toThrow(held);
    };
    await refuse();
    relay.deliver(restarted);
    relay.restarts[0].answer.resolve();
    await flush();
    await refuse();
    expect([relay.requests, relay.sent, relay.desktops]).toEqual([[], [], []]);
    relay.deliver(shot());
    void conv.send('hello');
    expect(relay.requests.map((r) => r.command)).toEqual([{ type: 'prompt', message: 'hello' }]);
  });

  it('a session closed or restarted by someone else is no confirmation', async () => {
    const { relay, conv } = live();
    const seen = settled(conv.restart());
    relay.deliver(restarted);
    relay.deliver(shot());
    await flush();
    expect([seen.done, conv.view.restarting]).toEqual([false, true]);
  });

  it('only an idle session: working, asking or running a ! line it isn’t asked', async () => {
    const busy = 'This session is still working or waits for your answer. Try again once it finishes.';
    const working = live(shot({}, { isStreaming: true }));
    await expect(working.conv.restart()).rejects.toThrow(busy);
    const asking = live();
    asking.relay.deliver(event(confirmRequest));
    await expect(asking.conv.restart()).rejects.toThrow(busy);
    const shell = live();
    void shell.conv.send('!sleep 9');
    await expect(shell.conv.restart()).rejects.toThrow(busy);
    expect([working, asking, shell].flatMap(({ relay }) => relay.restarts)).toEqual([]);
  });

  it('an older server, which would stop a working session, is never asked', async () => {
    const { relay, conv } = live();
    relay.capabilities = { restartIfIdle: false };
    await expect(conv.restart()).rejects.toThrow('Update Gentle Shell’s server on this machine to reload its sessions from here.');
    expect(relay.restarts).toEqual([]);
  });

  it('without its folder or conversation it would start another one: not asked', async () => {
    const { relay, conv } = live(snapshot());
    await expect(conv.restart()).rejects.toThrow('Couldn’t reload it: the machine didn’t say its folder and conversation.');
    expect(relay.restarts).toEqual([]);
  });

  it('a refusal changes nothing and says why', async () => {
    const { relay, conv } = live();
    const seen = settled(conv.restart());
    relay.restarts[0].answer.reject(new RelayRequestError('that session is running a turn', 'host'));
    await flush();
    expect(seen.error).toBe('Couldn’t reload it: that session is running a turn');
    expect([conv.view.restarting, conv.view.status, relay.attaches.length]).toEqual([false, 'live', 1]);
  });

  it('refused because the conversation changed, it shows the one the session has now', async () => {
    const { relay, conv } = live();
    settled(conv.restart());
    relay.restarts[0].answer.reject(new RelayRequestError("the session's folder or conversation changed; it was not restarted", 'host'));
    await flush();
    expect([relay.attaches.length, conv.view.restarting]).toEqual([2, true]);
    relay.deliver(shot({ messages: [userMessage('other')] }));
    expect(conv.view.restarting).toBe(false);
  });

  it('a lost answer says it isn’t confirmed, and nothing goes out until the session is read again', async () => {
    const { relay, conv } = live();
    const seen = settled(conv.restart());
    relay.restarts[0].answer.reject(new RelayRequestError('restart timed out', 'timeout'));
    await flush();
    expect(seen.error).toBe('The machine didn’t confirm the restart. Check the session before trying again.');
    expect([relay.attaches.length, conv.view.restarting]).toEqual([2, true]);
    relay.deliver(shot());
    expect(conv.view.restarting).toBe(false);
  });

  it('survives the connection going: held until the reconnected conversation shows', async () => {
    const { relay, conv } = live();
    const seen = settled(conv.restart());
    relay.setState('unreachable');
    relay.restarts[0].answer.reject(new RelayRequestError('connection closed', 'closed'));
    await flush();
    expect([seen.done, conv.view.restarting]).toEqual([true, true]);
    relay.setState('connected');
    relay.deliver(shot());
    expect([conv.view.status, conv.view.restarting]).toEqual(['live', false]);
  });

  describe('whose last follower leaves before it ends', () => {
    it('worked, if the machine confirms it after or had confirmed it', async () => {
      const after = live();
      const later = settled(after.conv.restart());
      after.conv.stop();
      await flush();
      expect(later.done).toBe(false);
      after.relay.restarts[0].answer.resolve();
      await flush();
      const before = live();
      const confirmed = settled(before.conv.restart());
      before.relay.restarts[0].answer.resolve();
      await flush();
      before.conv.stop();
      await flush();
      expect([later, confirmed]).toEqual([{ done: true, error: '' }, { done: true, error: '' }]);
    });

    it('failed, if the machine refuses it', async () => {
      const { relay, conv } = live();
      const seen = settled(conv.restart());
      conv.stop();
      relay.restarts[0].answer.reject(new RelayRequestError('that session is running a turn', 'host'));
      await flush();
      expect(seen.error).toBe('Couldn’t reload it: that session is running a turn');
    });
  });

  it('confirmed, but whose session then ends, says why', async () => {
    const { relay, conv } = live();
    const seen = settled(conv.restart());
    relay.restarts[0].answer.resolve();
    await flush();
    relay.deliver({ type: 'error', session: SESSION, message: 'gone' });
    await flush();
    expect(seen.error).toMatch(/gone/);
  });
});
