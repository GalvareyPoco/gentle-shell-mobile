import { answers as answersAtWire, silentRelay } from '../../testing/relayHarness';
import { appendReply, assignmentRun, createBot, deleteBot, getDaily, listAssignments, listBots, listReplies, setDaily, submitAssignment } from '../bots';
import { RelayRequestError, type RelayClient } from '../client';
import { TOOLS_HELLO } from '../fakeToolsSample';
import type { AssignmentRun } from '../tools';

/** Fresh ids `rand-1`, `rand-2`, … for each client. */
const counting = () => {
  let n = 0;
  return { randomId: () => `rand-${++n}` };
};

/** A client whose host offers every tool (less `off`) and answers nothing: the test answers. */
const connected = (off: Record<string, false> = {}) => silentRelay({ hello: { ...TOOLS_HELLO, ...off } }, counting());

const answers = <T>(call: (c: RelayClient) => Promise<T>, sent: Record<string, unknown>, answer: (id: string) => Record<string, unknown>, expected: T) =>
  answersAtWire(call, sent, answer, expected, TOOLS_HELLO, counting());

const BOT = 'a1b2c3d4e5f60718';
const ASSIGNMENT = '0123456789abcdef';

describe('bots', () => {
  const bot = { id: BOT, name: 'Docs', instructions: 'Keep docs fresh', cwd: '/home/me/docs' };

  it('bot_create sends only name, instructions and cwd, answering bot_created', () =>
    answers(
      (c) => createBot(c, { name: 'Docs', instructions: 'Keep docs fresh', cwd: '/home/me/docs' }),
      { type: 'bot_create', bot: { name: 'Docs', instructions: 'Keep docs fresh', cwd: '/home/me/docs' } },
      (id) => ({ type: 'bot_created', id, bot }),
      bot,
    ));

  it('a malformed bot_created is refused', async () => {
    const relay = await connected();
    const made = createBot(relay.client, { name: 'Docs', instructions: 'x', cwd: '/d' });
    relay.conn().deliver({ type: 'bot_created', id: relay.last()!.id, bot: {} });
    await expect(made).rejects.toMatchObject({ kind: 'host', message: 'the server sent an invalid bot definition' });
  });

  it('bot_list answers bots', () => answers((c) => listBots(c), { type: 'bot_list' }, (id) => ({ type: 'bots', id, bots: [bot] }), [bot]));

  it('bot_delete answers bot_deleted', () =>
    answers(
      (c) => deleteBot(c, BOT),
      { type: 'bot_delete', botId: BOT },
      (id) => ({ type: 'bot_deleted', id, botId: BOT }),
      undefined,
    ));

  it('bot_assignment_submit carries a fresh submissionId and answers bot_assignment_submitted', () =>
    answers(
      (c) => submitAssignment(c, BOT, 'Update the changelog'),
      { type: 'bot_assignment_submit', botId: BOT, submissionId: 'rand-1', text: 'Update the changelog' },
      (id) => ({
        type: 'bot_assignment_submitted',
        id,
        assignment: { id: ASSIGNMENT, botId: BOT, submissionId: 'rand-1', text: 'Update the changelog', state: 'queued' },
      }),
      { id: ASSIGNMENT, botId: BOT, submissionId: 'rand-1', text: 'Update the changelog', state: 'queued' },
    ));

  it('a retry sends the same submissionId', async () => {
    const relay = await connected();
    void submitAssignment(relay.client, BOT, 'Again', 'sub-1').catch(() => undefined);
    expect(relay.last()!.submissionId).toBe('sub-1');
  });

  it('bot_assignment_list answers bot_assignments with runs', () =>
    answers(
      (c) => listAssignments(c, BOT),
      { type: 'bot_assignment_list', botId: BOT },
      (id) => ({
        type: 'bot_assignments',
        id,
        botId: BOT,
        assignments: [{ id: ASSIGNMENT, botId: BOT, submissionId: 's', text: 'Do it', state: 'queued' }],
        runs: { [ASSIGNMENT]: { state: 'delivered', sessionId: 'ffffffffffffffff', sessionAvailable: true, activity: 'working' } },
      }),
      {
        botId: BOT,
        assignments: [{ id: ASSIGNMENT, botId: BOT, submissionId: 's', text: 'Do it', state: 'queued' }],
        runs: { [ASSIGNMENT]: { state: 'delivered', sessionId: 'ffffffffffffffff', sessionAvailable: true, activity: 'working' } },
      },
    ));

  it('bot_assignment_start and _status answer bot_assignment_run', async () => {
    const run: AssignmentRun = { state: 'delivered', sessionId: 'ffffffffffffffff', sessionAvailable: true };
    await answers(
      (c) => assignmentRun(c, BOT, ASSIGNMENT, true),
      { type: 'bot_assignment_start', botId: BOT, assignmentId: ASSIGNMENT },
      (id) => ({ type: 'bot_assignment_run', id, botId: BOT, assignmentId: ASSIGNMENT, ...run }),
      run,
    );
    await answers(
      (c) => assignmentRun(c, BOT, ASSIGNMENT, false),
      { type: 'bot_assignment_status', botId: BOT, assignmentId: ASSIGNMENT },
      (id) => ({ type: 'bot_assignment_run', id, botId: BOT, assignmentId: ASSIGNMENT, ...run }),
      run,
    );
  });

  it('a run for another assignment is refused', async () => {
    const relay = await connected();
    const run = assignmentRun(relay.client, BOT, ASSIGNMENT, false);
    relay.conn().deliver({ type: 'bot_assignment_run', id: relay.last()!.id, botId: BOT, assignmentId: 'ffffffffffffffff', state: 'delivered', sessionId: null, sessionAvailable: false });
    await expect(run).rejects.toMatchObject({ kind: 'host', message: 'the server sent an invalid assignment run' });
  });

  it('bot_assignment_reply_append and _list', async () => {
    const reply = { botId: BOT, assignmentId: ASSIGNMENT, replyId: 'rand-1', text: 'Also the README' };
    await answers(
      (c) => appendReply(c, BOT, ASSIGNMENT, 'Also the README'),
      { type: 'bot_assignment_reply_append', botId: BOT, assignmentId: ASSIGNMENT, replyId: 'rand-1', text: 'Also the README' },
      (id) => ({ type: 'bot_assignment_reply_appended', id, reply }),
      reply,
    );
    await answers(
      (c) => listReplies(c, BOT, ASSIGNMENT),
      { type: 'bot_assignment_reply_list', botId: BOT, assignmentId: ASSIGNMENT },
      (id) => ({ type: 'bot_assignment_replies', id, botId: BOT, assignmentId: ASSIGNMENT, replies: [reply] }),
      [reply],
    );
  });

  it('bot_activation_daily_get and _set answer bot_activation_daily', async () => {
    const daily = { workKey: 'daily', text: 'Triage issues', time: '09:30', days: [1, 2, 3, 4, 5] };
    await answers(
      (c) => getDaily(c, BOT),
      { type: 'bot_activation_daily_get', botId: BOT },
      (id) => ({ type: 'bot_activation_daily', id, botId: BOT, daily, clock: { time: '08:00', utcOffsetMinutes: -180 } }),
      { botId: BOT, daily, clock: { time: '08:00', utcOffsetMinutes: -180 } },
    );
    await answers(
      (c) => setDaily(c, BOT, null),
      { type: 'bot_activation_daily_set', botId: BOT, daily: null },
      (id) => ({ type: 'bot_activation_daily', id, botId: BOT, daily: null }),
      { botId: BOT, daily: null },
    );
  });
});

describe('bots refused when the host does not offer them', () => {
  const cases: [string, (c: RelayClient) => Promise<unknown>][] = [
    ['botDefinitions', (c) => createBot(c, { name: 'a', instructions: 'b', cwd: '/c' })],
    ['botDefinitions', (c) => listBots(c)],
    ['botDelete', (c) => deleteBot(c, BOT)],
    ['botAssignments', (c) => submitAssignment(c, BOT, 'x')],
    ['botAssignments', (c) => listAssignments(c, BOT)],
    ['botAssignmentRuns', (c) => assignmentRun(c, BOT, ASSIGNMENT, true)],
    ['botAssignmentRuns', (c) => assignmentRun(c, BOT, ASSIGNMENT, false)],
    ['botAssignmentReplies', (c) => appendReply(c, BOT, ASSIGNMENT, 'x')],
    ['botAssignmentReplies', (c) => listReplies(c, BOT, ASSIGNMENT)],
    ['botActivations', (c) => getDaily(c, BOT)],
    ['botActivations', (c) => setDaily(c, BOT, null)],
  ];

  it.each(cases)('without %s nothing is sent and the call is refused', async (flag, call) => {
    const relay = await connected({ [flag]: false });
    await expect(call(relay.client)).rejects.toBeInstanceOf(RelayRequestError);
    await expect(call(relay.client)).rejects.toMatchObject({ kind: 'unsupported' });
    expect(relay.wire()).toEqual([]);
  });
});
