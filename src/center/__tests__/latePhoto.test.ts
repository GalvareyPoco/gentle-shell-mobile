import { chatKey, closedKey, ChatWorks, NEW_CHAT } from '../../conversation/chatWork';
import { AttachedFile } from '../../conversation/files';
import type { PickedImage } from '../../conversation/ui/images';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush } from '../../testing/relayHarness';
import { Talk } from '../talk';

const CLOSED = 'The session “a” closed.';
const NOT_KEPT = `${CLOSED} Its images and files weren’t kept.`;
const PHOTO = { uri: 'file:///p.png' } as PickedImage;
const A = chatKey('box:47471', 'a');

async function sent() {
  const clock = new FakeClock();
  const relay = await connectedRelay({ sessions: ['a', 'b'].map((id) => ({ id, title: id, state: 'idle' as const })) }, { clock });
  const chats = new ChatWorks<PickedImage>({ storage: new MemoryStorage(), clock });
  const talk = new Talk({ chats, clock });
  talk.reach({ client: () => relay.client });
  const lists = (...ids: string[]) =>
    talk.follow([
      {
        machine: { id: 'm1', name: 'Workstation', host: 'box', port: 47471 } as unknown as MachineView['machine'],
        state: 'connected',
        sessions: ids.map((id) => ({ id, title: id })),
        listed: true,
        reason: null,
        capabilities: NO_CAPABILITIES,
        via: null,
        unreachable: [],
      },
    ]);
  const choose = (id: string | null) => talk.choose(id === null ? null : { machineId: 'm1', sessionId: id, title: id });
  lists('a', 'b');
  choose('a');
  talk.write(A, 'Look');
  await talk.send(talk.snapshot().chosen!);
  await flush();
  expect(talk.snapshot().note?.kind).toBe('sent');
  const release = jest.fn();
  const file = new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release });
  const answers = () => talk.chat(A).attach(async () => ({ images: [PHOTO], files: [file], errors: [] }));
  return { chats, talk, lists, choose, answers, release, work: chats.chat(A) };
}

describe('a photo asked from the gallery before Send, that comes once the message went and the session closed', () => {
  it.each([
    ['still chosen as it closed', () => undefined],
    ['left before it closed', (env: Awaited<ReturnType<typeof sent>>) => env.choose(null)],
  ])('is not kept, and that is said once (%s)', async (_what, leaves) => {
    const env = await sent();
    leaves(env);
    env.lists('b');
    await env.answers();
    expect([env.work.draft, env.work.attaching, env.talk.images(NEW_CHAT)]).toEqual([null, false, []]);
    expect(env.release).toHaveBeenCalledTimes(1);
    expect(env.talk.snapshot().note).toEqual({ kind: 'info', text: NOT_KEPT });
    env.talk.say(null);
    env.lists('b');
    expect([env.talk.snapshot().note, env.talk.why(NEW_CHAT)]).toEqual([null, '']);
  });

  it('is said in the new session’s field while someone else is chosen', async () => {
    const env = await sent();
    env.choose('b');
    env.lists('b');
    await env.answers();
    expect(env.work.draft).toBeNull();
    expect(env.talk.snapshot()).toMatchObject({ chosen: { sessionId: 'b' } });
    expect(env.talk.why(NEW_CHAT)).toBe(NOT_KEPT);
  });

  it('is let go though the list comes while it is being read', async () => {
    const env = await sent();
    env.lists('b');
    let end!: () => void;
    const reading = env.work.attach(() => new Promise((done) => (end = () => done({ images: [PHOTO], files: [], errors: [] }))));
    env.lists('b');
    expect(env.talk.snapshot().note?.text).toBe(NOT_KEPT);
    env.talk.say(null);
    end();
    await reading;
    expect([env.work.draft, env.work.attaching, env.talk.snapshot().note]).toEqual([null, false, null]);
  });

  it('is as what was dictated then, whose words are kept apart', async () => {
    const env = await sent();
    env.choose(null);
    env.lists('b');
    env.work.dictate('and this');
    expect([env.work.draft, env.talk.text(NEW_CHAT), env.talk.text(closedKey(A))]).toEqual([null, '', 'and this']);
    expect(env.talk.snapshot().note?.text).toBe(CLOSED);
  });

  it('is kept while the session is there, and when it is there again', async () => {
    const env = await sent();
    env.choose(null);
    await env.answers();
    expect(env.work.draft?.images).toEqual([PHOTO]);
    env.lists('b');
    expect(env.talk.snapshot().note?.text).toBe(NOT_KEPT);
    env.lists('a', 'b');
    await env.answers();
    expect(env.work.draft?.images).toEqual([PHOTO]);
  });

  it('stays in its conversation while that one is on screen', async () => {
    const env = await sent();
    const visit = env.work.enter();
    env.lists('b');
    await env.answers();
    expect(env.work.draft?.images).toEqual([PHOTO]);
    visit.leave();
    env.lists('b');
    expect([env.work.draft, env.talk.snapshot().note?.text]).toEqual([null, NOT_KEPT]);
  });
});
