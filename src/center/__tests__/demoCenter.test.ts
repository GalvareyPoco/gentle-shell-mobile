import { followConversation } from '../../conversation/follow';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { DEMO_MACHINES, demoTransport } from '../../relay/demo';
import { parseQuestionDetails, parseSessionDetails, parseSubagentDetails } from '../../relay/protocol';
import { pump } from '../../testing/relayHarness';
import { answerQuestion } from '../answer';
import { answeredBy, ownWords } from '../question';
import { centerSessions, totals } from '../rules';

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

async function demo() {
  const store = await MachineStore.load(new MemoryStorage());
  for (const { name, address } of DEMO_MACHINES) await store.add({ name, address });
  const fleet = new Fleet({ store, transport: demoTransport() });
  fleet.start();
  await tick();
  await pump();
  return fleet;
}

describe('the Command center on the demo relay', () => {
  it('serves questions of two kinds, a to-do, a failure and subagents', async () => {
    const fleet = await demo();
    const { machines } = fleet.snapshot();
    const sessions = centerSessions(machines, []);
    const listed = machines.flatMap((machine) => machine.sessions);
    const asks = sessions.filter((session) => session.question);
    expect(asks.map((session) => answeredBy(session.question!)).sort()).toEqual(['confirm', 'options']);
    expect(asks.some((session) => ownWords(session.question!) !== null)).toBe(true);
    expect(listed.filter((entry) => entry.todo).length).toBeGreaterThanOrEqual(1);
    expect(listed.filter((entry) => entry.failed).length).toBeGreaterThanOrEqual(1);
    expect(listed.some((entry) => (entry.subagents?.shown.length ?? 0) > 1)).toBe(true);
    const list = asks.find((session) => answeredBy(session.question!) === 'options')!;
    const answer = await fleet.client(list.machineId)!.request(list.sessionId, { type: 'get_session_details' });
    const details = parseQuestionDetails(answer, list.question!.id)!;
    expect([details.number, details.of, details.descriptions.size > 0, details.context.length > 0]).toEqual([1, 2, true, true]);
    fleet.stop();
  });

  it('has a session at work with a last answer, five tasks, one blocked, and four subagents told in detail', async () => {
    const fleet = await demo();
    const session = centerSessions(fleet.snapshot().machines, []).find((other) => other.sessionId === 'ws-2')!;
    const client = fleet.client(session.machineId)!;
    const told = parseSessionDetails(await client.request('ws-2', { type: 'get_session_details' }))!;
    expect(told.tasks.map((task) => task.status).sort()).toEqual(['blocked', 'done', 'done', 'in_progress', 'pending']);
    expect(session.todo).toMatchObject({ done: 2, doing: 1, blocked: 1, total: 5 });
    expect(told.subagents.map((one) => one.state).sort()).toEqual(['failed', 'finished', 'running', 'waiting']);
    expect(session.subagents!.shown.length + session.subagents!.more).toBe(4);
    for (const { id } of told.subagents) {
      const about = parseSubagentDetails(await client.request('ws-2', { type: 'get_session_details', subagent: id }), id);
      expect(about).toMatchObject({ id, asked: expect.any(String), steps: expect.any(Array) });
    }
    const { session: followed, release } = followConversation(client, 'ws-2');
    await tick();
    expect(followed.view.transcript.agent.working).toBe(true);
    expect(followed.view.transcript.items.some((item) => item.kind === 'assistant' && item.blocks.some((block) => block.type === 'text' && block.text.length > 300))).toBe(true);
    await followed.send('And the docs?');
    await tick();
    expect(followed.view.transcript.agent.queue).toEqual([]);
    release();
    fleet.stop();
  });

  it('goes to the second question once the first is answered, then goes on working', async () => {
    const fleet = await demo();
    const session = () => centerSessions(fleet.snapshot().machines, []).find((other) => other.sessionId === 'ws-1')!;
    const first = session().question!;
    const client = fleet.client(session().machineId)!;
    const clock = { now: Date.now, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>) };
    const pick = async () => {
      const { id, options } = session().question!;
      expect(await answerQuestion(client, 'ws-1', id, { value: options[0] }, clock)).toEqual({ kind: 'sent' });
      await tick();
    };
    await pick();
    expect(session().question?.id).not.toBe(first.id);
    await pick();
    expect(session()).toMatchObject({ state: 'working' });
    fleet.stop();
  });

  it('has two machines, and sessions that wait, work, failed, are idle and sleep', async () => {
    const fleet = await demo();
    const { machines } = fleet.snapshot();
    const sessions = centerSessions(machines, []);
    fleet.stop();
    expect(machines.filter((m) => m.sessions.length > 0).length).toBeGreaterThanOrEqual(2);
    expect(totals(sessions).map(([state]) => state)).toEqual(['needs', 'failed', 'working', 'idle', 'asleep']);
    expect(sessions.filter((s) => s.state === 'failed').every((s) => !!s.why)).toBe(true);
  });
});
