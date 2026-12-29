import { chatKey, ChatWorks, NEW_CHAT } from '../../conversation/chatWork';
import { AttachedFile } from '../../conversation/files';
import { t } from '../../i18n';
import type { PickedImage } from '../../conversation/ui/images';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { put } from '../../testing/chatWork';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import { RETRY_MS } from '../../relay/client';
import type { FakeHostOptions } from '../../relay/fakeTransport';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush } from '../../testing/relayHarness';
import { READY_MS } from '../deliver';
import type { CenterSession, Place } from '../rules';
import { Talk } from '../talk';

const SESSIONS: SessionEntry[] = [
  { id: 'a', title: 'Fix the form', cwd: '/home/me/shop', state: 'idle', since: 1 },
  { id: 'b', title: 'Release notes', cwd: '/home/me/docs', state: 'idle', since: 2 },
];
const SHOP: Place = { machineId: 'm1', machineName: 'Workstation', root: '/home/me/shop', name: 'shop' };
const A = chatKey('box:47471', 'a');
const B = chatKey('box:47471', 'b');

async function setup(options: FakeHostOptions = {}, storage = new MemoryStorage()) {
  const clock = new FakeClock();
  const relay = await connectedRelay({ sessions: SESSIONS.map((s) => ({ ...s })), ...options }, { clock });
  const drafts = new ChatWorks<PickedImage>({ storage, clock });
  await drafts.load();
  const talk = new Talk({ chats: drafts, clock });
  await flush();
  const hosts = { client: (id: string) => (id === 'm1' ? relay.client : undefined) };
  const session = (id: string): CenterSession => {
    const entry = SESSIONS.find((s) => s.id === id)!;
    return { key: `m1/${id}`, machineId: 'm1', machineName: 'Workstation', sessionId: id, title: entry.title, folder: 'shop', cwd: entry.cwd, state: 'idle' };
  };
  const machines = (ids: string[], over: Partial<MachineView> = {}): MachineView[] => [
    {
      machine: { id: 'm1', name: 'Workstation', host: 'box', port: 47471 } as unknown as MachineView['machine'],
      state: 'connected',
      sessions: ids.map((id) => ({ id, title: id })),
      listed: true,
      reason: null,
      capabilities: NO_CAPABILITIES,
      via: null,
      unreachable: [],
      ...over,
    },
  ];
  talk.follow(machines(['a', 'b', 'fake-1']));
  const prompts = () => relay.commands().filter((c) => c.type === 'prompt').map((c) => c.message);
  const hold = (type: string) => {
    const conn = relay.conn();
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (message) => (message.type === type ? void held.push(message) : handle(message));
    return {
      held,
      release: async () => {
        conn.onSend = handle;
        held.splice(0).forEach(handle);
        await flush();
      },
    };
  };
  const loseAnswers = (type: string) => {
    const conn = relay.conn();
    const deliver = conn.deliver.bind(conn);
    conn.deliver = (message) => (message.type === type ? undefined : deliver(message));
  };
  const write = (id: string | null, text: string) => {
    talk.choose(id === null ? null : session(id), hosts);
    talk.write(id === null ? NEW_CHAT : chatKey('box:47471', id), text);
  };
  return { clock, relay, drafts, talk, hosts, session, machines, prompts, hold, loseAnswers, write, storage };
}

describe('a message to a session that isn’t open', () => {
  it('reaches it without opening it, and leaves the field only when the machine confirms', async () => {
    const env = await setup();
    env.write('a', '  Run the tests ');
    const wire = env.hold('request');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    expect(env.relay.sent('attach').map((m) => m.session)).toEqual(['a']);
    expect(wire.held.map((m) => m.command)).toEqual([{ type: 'prompt', message: 'Run the tests' }]);
    expect(env.talk.text(A)).toBe('Run the tests');
    expect(env.talk.snapshot().sending).toEqual([A]);
    await wire.release();
    expect(env.talk.text(A)).toBe('');
    expect(env.talk.snapshot()).toMatchObject({ sending: [], chosen: { sessionId: 'a' }, note: { kind: 'sent', text: 'Sent to “Fix the form”', open: { machineId: 'm1', sessionId: 'a', title: 'Fix the form', cwd: '/home/me/shop' } } });
    expect(env.relay.sent('detach').map((m) => m.session)).toEqual(['a']);
    expect(env.prompts()).toEqual(['Run the tests']);
  });

  it('steers one that works', async () => {
    const env = await setup();
    env.relay.host.conversation('a').command({ type: 'prompt', message: 'please confirm' });
    env.write('a', 'Skip the lint');
    await env.talk.send(env.session('a'), env.hosts);
    expect(env.relay.commands()).toEqual([{ type: 'prompt', message: 'Skip the lint', streamingBehavior: 'steer' }]);
  });

  it('goes once with a double tap', async () => {
    const env = await setup();
    env.write('a', 'Go on');
    await Promise.all([env.talk.send(env.session('a'), env.hosts), env.talk.send(env.session('a'), env.hosts)]);
    await env.talk.send(env.session('a'), env.hosts);
    expect(env.prompts()).toEqual(['Go on']);
  });

  it('stays with the reason when the machine refuses it, and can be sent again', async () => {
    const env = await setup({ refuseCommands: ['prompt'] });
    env.write('a', 'Go on');
    await env.talk.send(env.session('a'), env.hosts);
    expect(env.talk.text(A)).toBe('Go on');
    expect(env.talk.snapshot()).toMatchObject({ sending: [], note: { kind: 'refused', text: 'Not sent: Unknown command: prompt' } });
    await env.talk.send(env.session('a'), env.hosts);
    expect(env.prompts()).toEqual(['Go on', 'Go on']);
  });

  it('sends nothing to a machine out of reach', async () => {
    const env = await setup();
    env.write('a', 'Go on');
    env.relay.client.close();
    await env.talk.send(env.session('a'), env.hosts);
    expect(env.talk.text(A)).toBe('Go on');
    expect(env.talk.snapshot().note).toEqual({ kind: 'refused', text: 'Its machine is out of reach. Your message is still here.' });
    expect(env.prompts()).toEqual([]);
  });

  it('leaves a ! command to the session’s own screen', async () => {
    const env = await setup();
    env.write('a', ' !npm test');
    await env.talk.send(env.session('a'), env.hosts);
    expect(env.relay.sent('attach')).toEqual([]);
    expect(env.talk.text(A)).toBe(' !npm test');
    expect(env.talk.snapshot().note?.kind).toBe('refused');
  });

  describe('with something attached', () => {
    const photo = { type: 'image', mimeType: 'image/png', data: 'UE5H', uri: 'file:///p.png' } as PickedImage;
    const file = (release: () => void = () => undefined) => new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release });
    const PNG = { type: 'image', mimeType: 'image/png', data: 'UE5H' };
    const LISTED = 'Look\n\nAttached files:\n- /srv/uploads/a/1/report.pdf';
    const kept = (env: Awaited<ReturnType<typeof setup>>, key = A) => [env.drafts.chat(key).draft?.images ?? [], env.drafts.chat(key).draft?.files ?? []];

    it.each([
      ['an image', 'Look', [photo], () => [], { type: 'prompt', message: 'Look', images: [PNG] }],
      ['an image and no text', '', [photo], () => [], { type: 'prompt', message: '', images: [PNG] }],
      ['a file', 'Look', [], () => [file()], { type: 'prompt', message: LISTED }],
      ['both', 'Look', [photo], () => [file()], { type: 'prompt', message: LISTED, images: [PNG] }],
    ])('%s: it goes with them, once, and nothing stays', async (_what, text, images, files, prompt) => {
      const env = await setup();
      await put(env.drafts.chat(A), text, images, files());
      env.talk.choose(env.session('a'), env.hosts);
      await Promise.all([env.talk.send(env.session('a'), env.hosts), env.talk.send(env.session('a'), env.hosts)]);
      expect(env.relay.commands().filter((c) => c.type === 'prompt')).toEqual([prompt]);
      expect(env.talk.snapshot()).toMatchObject({ sending: [], note: { kind: 'sent', text: 'Sent to “Fix the form”' } });
      expect([env.talk.text(A), ...kept(env)]).toEqual(['', [], []]);
    });

    it('shows them as going until the machine confirms', async () => {
      const env = await setup();
      const report = file();
      await put(env.drafts.chat(A), 'Look', [photo], [report]);
      env.talk.choose(env.session('a'), env.hosts);
      const wire = env.hold('request');
      void env.talk.send(env.session('a'), env.hosts);
      await flush();
      expect([env.talk.text(A), env.talk.images(A), env.talk.files(A)]).toEqual(['Look', [photo], [report]]);
      await wire.release();
      await flush();
      expect([env.talk.text(A), env.talk.images(A), env.talk.files(A)]).toEqual(['', [], []]);
    });

    it('a machine that refuses the message gives all of it back, with why', async () => {
      const env = await setup({ refuseCommands: ['prompt'] });
      const report = file();
      await put(env.drafts.chat(A), 'Look', [photo], [report]);
      env.talk.choose(env.session('a'), env.hosts);
      await env.talk.send(env.session('a'), env.hosts);
      expect([env.talk.text(A), ...kept(env)]).toEqual(['Look', [photo], [report]]);
      expect(env.talk.snapshot().note).toMatchObject({ kind: 'refused', text: 'Not sent: Unknown command: prompt' });
    });

    it('a server that takes no files says so, sends nothing and loses nothing', async () => {
      const env = await setup({ refuseCommands: ['save_file'] });
      const report = file();
      await put(env.drafts.chat(A), 'Look', [photo], [report]);
      env.talk.choose(env.session('a'), env.hosts);
      await env.talk.send(env.session('a'), env.hosts);
      expect([env.prompts(), env.talk.text(A), ...kept(env)]).toEqual([[], 'Look', [photo], [report]]);
      expect(env.talk.snapshot().note?.text).toBe(`Not sent: ${t('phone.ui.files_unsupported', { machine: 'Workstation' })}`);
    });

    it('nothing goes while what was picked is still being read, and it says so', async () => {
      const env = await setup();
      env.write('a', 'Look at this');
      let finish!: () => void;
      const reading = env.drafts.chat(A).attach(() => new Promise((resolve) => (finish = () => resolve({ images: [photo], files: [], errors: [] }))));
      await env.talk.send(env.session('a'), env.hosts);
      expect([env.prompts(), env.talk.snapshot().note]).toEqual([[], { kind: 'refused', text: 'Preparing what you attached…', open: { machineId: 'm1', sessionId: 'a', title: 'Fix the form', cwd: '/home/me/shop' } }]);
      finish();
      await reading;
      expect(env.drafts.chat(A).draft).toMatchObject({ text: 'Look at this', images: [photo] });
    });

    it('starts a session with them', async () => {
      const env = await setup();
      await put(env.drafts.chat(NEW_CHAT), 'Look', [photo], [file()]);
      await env.talk.send(SHOP, env.hosts);
      expect(env.relay.commands().filter((c) => c.type === 'prompt')).toEqual([{ type: 'prompt', message: 'Look\n\nAttached files:\n- /srv/uploads/fake-1/1/report.pdf', images: [PNG] }]);
      expect(kept(env, NEW_CHAT)).toEqual([[], []]);
    });

    it('a session that started on a server that takes no files has them all in its field', async () => {
      const env = await setup({ refuseCommands: ['save_file'] });
      const report = file();
      await put(env.drafts.chat(NEW_CHAT), 'Look', [photo], [report]);
      await env.talk.send(SHOP, env.hosts);
      const started = chatKey('box:47471', 'fake-1');
      expect(env.prompts()).toEqual([]);
      expect(env.talk.snapshot()).toMatchObject({ chosen: { sessionId: 'fake-1' }, note: { kind: 'refused' } });
      expect(env.talk.snapshot().note?.text).toContain(t('phone.ui.files_unsupported', { machine: 'Workstation' }));
      expect([env.talk.text(started), ...kept(env, started)]).toEqual(['Look', [photo], [report]]);
      expect(kept(env, NEW_CHAT)).toEqual([[], []]);
    });

    it('a session that can’t start leaves them where they were', async () => {
      const env = await setup();
      const report = file();
      await put(env.drafts.chat(NEW_CHAT), 'Look', [photo], [report]);
      await env.talk.send({ ...SHOP, root: '/nowhere' }, { client: () => ({ state: 'connected', open: async () => Promise.reject(new Error('no such folder')) }) as never });
      expect([env.talk.text(NEW_CHAT), ...kept(env, NEW_CHAT)]).toEqual(['Look', [photo], [report]]);
      expect(env.talk.snapshot().note?.kind).toBe('refused');
    });

    it('when that session closes, says that only the text was kept', async () => {
      const env = await setup();
      const release = jest.fn();
      await put(env.drafts.chat(A), 'Look', [], [new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release })]);
      env.write('a', 'Look at this');
      env.talk.follow(env.machines(['b']));
      expect(env.talk.text(NEW_CHAT)).toBe('Look at this');
      expect(env.talk.snapshot().note).toEqual({ kind: 'info', text: 'This session closed. Its images and files weren’t kept.' });
      expect(env.drafts.chat(A).draft).toBeNull();
      expect(release).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['with a text', 'Look at this'],
      ['alone', ''],
    ])('when that session closes while a pick is still being read, %s: it is thrown away, and that is said', async (_what, text) => {
      const env = await setup();
      const release = jest.fn();
      env.write('a', text);
      let finish!: () => void;
      const late = new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release });
      const reading = env.drafts.chat(A).attach(() => new Promise((resolve) => (finish = () => resolve({ images: [], files: [late], errors: [] }))));
      env.talk.follow(env.machines(['b']));
      expect(env.talk.text(NEW_CHAT)).toBe(text);
      expect(env.talk.snapshot()).toMatchObject({ chosen: null, note: { kind: 'info', text: 'This session closed. Its images and files weren’t kept.' } });
      expect(env.drafts.chat(A).attaching).toBe(false);
      finish();
      await reading;
      expect(env.drafts.chat(A).draft).toBeNull();
      expect(release).toHaveBeenCalledTimes(1);
    });
  });

  describe('whose files the app left behind when it closed', () => {
    const LOST = 'These files were attached but not sent, and they were not kept: report.pdf. Attach them again.';
    const again = async () => {
      const storage = new MemoryStorage();
      const before = new ChatWorks<PickedImage>({ storage, clock: new FakeClock() });
      await before.load();
      await put(before.chat(A), 'See the report', [], [new AttachedFile({ name: 'report.pdf', size: 3, read: async () => 'QUJD', release: () => undefined })]);
      await before.flush();
      const env = await setup({}, storage);
      env.talk.choose(env.session('a'), env.hosts);
      return env;
    };

    it('says so before anything goes, once, and then it can go', async () => {
      const env = await again();
      await env.talk.send(env.session('a'), env.hosts);
      expect([env.prompts(), env.talk.text(A)]).toEqual([[], 'See the report']);
      expect(env.talk.snapshot().note).toMatchObject({ kind: 'refused', text: LOST, open: { sessionId: 'a' } });
      await env.talk.send(env.session('a'), env.hosts);
      expect(env.prompts()).toEqual(['See the report']);
    });

    it.each([
      ['told in its own chat', (env: Awaited<ReturnType<typeof again>>) => env.drafts.chat(A).hear(() => undefined)(), 'See the report'],
      ['written again', (env: Awaited<ReturnType<typeof again>>) => env.talk.write(A, 'Never mind the report'), 'Never mind the report'],
    ])('%s: it goes at once', async (_what, happens, text) => {
      const env = await again();
      happens(env);
      await env.talk.send(env.session('a'), env.hosts);
      expect(env.prompts()).toEqual([text]);
    });

    it('and whose session closes then says that only the text was kept', async () => {
      const env = await again();
      env.talk.follow(env.machines(['b']));
      expect(env.talk.text(NEW_CHAT)).toBe('See the report');
      expect(env.talk.snapshot().note?.text).toBe('This session closed. Its images and files weren’t kept.');
    });
  });
});

describe('a command that belongs to the session’s own screen', () => {
  it.each(['/reload', '/exit', '/quit'])('%s is not sent to its agent as text, and stays written', async (command) => {
    const { talk, hosts, session, prompts } = await setup();
    talk.choose(session('a'), hosts);
    talk.write(A, command);
    await talk.send(session('a'), hosts);
    expect(prompts()).toEqual([]);
    expect(talk.text(A)).toBe(command);
    expect(talk.snapshot().note).toMatchObject({ kind: 'refused', text: `${command} works in the session's own screen. Open it and write it there.`, open: { sessionId: 'a' } });
  });

  it('a text that only begins like one is a message', async () => {
    const { talk, hosts, session, prompts } = await setup();
    talk.choose(session('a'), hosts);
    talk.write(A, '/reload the page twice');
    await talk.send(session('a'), hosts);
    expect(prompts()).toEqual(['/reload the page twice']);
  });
});

describe('a message whose answer is lost', () => {
  it('counts as sent once the session shows it, and goes only once', async () => {
    const env = await setup();
    env.loseAnswers('response');
    env.write('a', 'Run the tests');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    expect(env.talk.text(A)).toBe('Run the tests');
    env.relay.host.conversation('a').playUntil('message_start');
    env.clock.advance(15000);
    await flush();
    expect(env.talk.text(A)).toBe('');
    expect(env.talk.snapshot().note?.kind).toBe('sent');
    expect(env.prompts()).toEqual(['Run the tests']);
  });

  it('is looked for again after a connection that dropped', async () => {
    const env = await setup();
    env.loseAnswers('response');
    env.write('a', 'Run the tests');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    env.relay.host.conversation('a').playUntil('message_start');
    env.relay.host.dropAll();
    await flush();
    expect(env.talk.snapshot().sending).toEqual([A]);
    env.clock.advance(RETRY_MS);
    await flush();
    await flush();
    expect(env.talk.snapshot()).toMatchObject({ sending: [], note: { kind: 'sent' } });
    expect(env.prompts()).toEqual(['Run the tests']);
  });

  it('stays when the session doesn’t show it, saying that it may have arrived, never sent again by itself', async () => {
    const env = await setup();
    env.hold('request');
    env.write('a', 'Run the tests');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    env.clock.advance(15000);
    await flush();
    env.clock.advance(60000);
    await flush();
    expect(env.talk.text(A)).toBe('Run the tests');
    expect(env.talk.snapshot().note).toMatchObject({ kind: 'refused', open: { sessionId: 'a' } });
    expect(env.talk.snapshot().note?.text).toMatch(/may already be queued or sent\. Check the conversation before sending it again\.$/);
    expect(env.prompts()).toEqual(['Run the tests']);
  });

  it('isn’t taken for the same words sent before', async () => {
    const env = await setup();
    env.relay.host.conversation('a').messages.push({ role: 'user', content: [{ type: 'text', text: 'continue' }] });
    env.hold('request');
    env.write('a', 'continue');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    env.clock.advance(15000);
    await flush();
    expect(env.talk.snapshot().note?.kind).toBe('refused');
  });
});

describe('a message that went out and whose end isn’t known', () => {
  const photo = { type: 'image', mimeType: 'image/png', data: 'UE5H', uri: 'file:///p.png' } as PickedImage;
  const PNG = { type: 'image', mimeType: 'image/png', data: 'UE5H' };
  const UNSURE = /may already be queued or sent\. Check the conversation before sending it again\.$/;
  type Env = Awaited<ReturnType<typeof setup>>;
  const said = (env: Env, text: string, images: object[] = []) => env.relay.host.conversation('a').messages.push({ role: 'user', content: [{ type: 'text', text }, ...images] });
  const goes = async (env: Env, text: string, images: PickedImage[] = []) => {
    await put(env.drafts.chat(A), text, images, []);
    env.talk.choose(env.session('a'), env.hosts);
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    expect(env.prompts()).toEqual([text]);
  };
  const waits = async (env: Env, ms: number) => {
    env.clock.advance(ms);
    await flush();
    await flush();
  };
  const reconnects = async (env: Env) => {
    env.relay.host.dropAll();
    await flush();
    await waits(env, RETRY_MS);
  };
  const isUnsure = (env: Env, text: string, images: PickedImage[] = [], draft = A) => {
    expect(env.talk.snapshot()).toMatchObject({ sending: [], note: { kind: 'refused' } });
    expect(env.talk.snapshot().note?.text).toMatch(UNSURE);
    expect(env.talk.snapshot().note?.text).not.toMatch(/Not sent/);
    expect([env.talk.text(draft), env.talk.images(draft)]).toEqual([text, images]);
    expect(env.prompts()).toEqual([text]);
  };
  const isSent = (env: Env, text: string) => {
    expect(env.talk.snapshot()).toMatchObject({ sending: [], note: { kind: 'sent' } });
    expect([env.talk.text(A), env.talk.images(A)]).toEqual(['', []]);
    expect(env.prompts()).toEqual([text]);
  };

  it('the link drops and doesn’t come back: it may have arrived', async () => {
    const env = await setup();
    env.hold('request');
    await goes(env, 'Run the tests');
    env.relay.client.close();
    await flush();
    await waits(env, READY_MS);
    isUnsure(env, 'Run the tests');
  });

  it('the link drops and comes back without it: it may have arrived, and it doesn’t go again', async () => {
    const env = await setup();
    env.hold('request');
    await goes(env, 'Run the tests');
    await reconnects(env);
    isUnsure(env, 'Run the tests');
    await waits(env, 60_000);
    expect(env.prompts()).toEqual(['Run the tests']);
  });

  const ends = (env: Env) => void (env.relay.host.sessions = env.relay.host.sessions.filter(({ id }) => id !== 'a'));

  it('the session ends: it may have arrived, and its text is kept with nobody chosen', async () => {
    const env = await setup();
    env.hold('request');
    await goes(env, 'Run the tests');
    ends(env);
    env.relay.conn().deliver({ type: 'detached', session: 'a', reason: "the session's agent stopped", exitCode: 1 });
    env.talk.follow(env.machines(['b']));
    await waits(env, 15_000);
    expect(env.talk.snapshot().chosen).toBeNull();
    isUnsure(env, 'Run the tests', [], NEW_CHAT);
  });

  it('the session ended while the link was down: it may have arrived, and the text says so where it goes when the list comes', async () => {
    const env = await setup();
    env.hold('request');
    await goes(env, 'Run the tests');
    ends(env);
    await reconnects(env);
    isUnsure(env, 'Run the tests');
    env.talk.follow(env.machines(['b']));
    expect(env.talk.snapshot()).toMatchObject({ chosen: null, note: { kind: 'info', text: 'This session closed.' } });
    expect([env.talk.text(A), env.talk.text(NEW_CHAT)]).toEqual(['', 'Run the tests']);
    expect(env.talk.why(NEW_CHAT)).toMatch(UNSURE);
    expect(env.prompts()).toEqual(['Run the tests']);
  });

  it('only photos, and the session shows them: they arrived', async () => {
    const env = await setup();
    env.loseAnswers('response');
    await goes(env, '', [photo]);
    env.relay.host.conversation('a').playUntil('message_start');
    await waits(env, 15_000);
    isSent(env, '');
  });

  it('only photos, as others sent before: those aren’t taken for them', async () => {
    const env = await setup();
    said(env, '', [PNG]);
    env.hold('request');
    await goes(env, '', [photo]);
    await waits(env, 15_000);
    isUnsure(env, '', [photo]);
  });

  it('the same text as an earlier one, which did arrive before the link dropped', async () => {
    const env = await setup();
    said(env, 'continue');
    env.hold('request');
    await goes(env, 'continue');
    said(env, 'continue');
    await reconnects(env);
    isSent(env, 'continue');
  });

  it('the same text as an earlier one, which isn’t there when the link comes back', async () => {
    const env = await setup();
    said(env, 'continue');
    env.hold('request');
    await goes(env, 'continue');
    await reconnects(env);
    isUnsure(env, 'continue');
  });

  it('the same text as one that waits in the queue: queued twice is arrived, once is not known', async () => {
    for (const arrives of [true, false]) {
      const env = await setup();
      const conversation = env.relay.host.conversation('a');
      conversation.command({ type: 'prompt', message: 'please confirm' });
      env.hold('request');
      await put(env.drafts.chat(A), 'continue', [], []);
      env.talk.choose(env.session('a'), env.hosts);
      void env.talk.send(env.session('a'), env.hosts);
      await flush();
      if (arrives) conversation.command({ type: 'steer', message: 'continue' });
      await waits(env, 15_000);
      if (arrives) isSent(env, 'continue');
      else isUnsure(env, 'continue');
    }
  });
});

describe('changing who gets it', () => {
  it('keeps what is written with each one', async () => {
    const env = await setup();
    env.write(null, 'A new thing');
    env.write('a', 'For the form');
    env.write('b', 'For the notes');
    expect([NEW_CHAT, A, B].map(env.talk.text)).toEqual(['A new thing', 'For the form', 'For the notes']);
  });

  it('while one is on its way leaves the other’s text alone, sent or not', async () => {
    const env = await setup({ refuseCommands: ['prompt'] });
    env.write('a', 'For the form');
    const wire = env.hold('request');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    env.write('b', 'For the notes');
    await wire.release();
    expect(env.talk.text(B)).toBe('For the notes');
    expect(env.talk.text(A)).toBe('For the form');
    expect(env.talk.snapshot()).toMatchObject({ chosen: { sessionId: 'b' }, note: { kind: 'refused', text: 'Fix the form: Not sent: Unknown command: prompt' } });
  });

  it('forgets the note of the last message, and so does writing', async () => {
    const env = await setup();
    env.talk.say({ kind: 'info', text: 'x' });
    env.talk.write(NEW_CHAT, 'y');
    expect(env.talk.snapshot().note).toBeNull();
    env.talk.say({ kind: 'info', text: 'x' });
    env.talk.choose(env.session('a'), env.hosts);
    expect(env.talk.snapshot().note).toBeNull();
  });
});

describe('a text that comes back from elsewhere', () => {
  it('goes ahead of what is in the field, at once, each after the one before', async () => {
    const env = await setup();
    env.write('a', 'Written here');
    const stop = env.talk.receives(A);
    const heard = jest.fn();
    env.talk.subscribe(heard);
    env.drafts.chat(A).giveBack({ text: 'From the queue', images: [], notes: ['why'] });
    expect(env.talk.text(A)).toBe('From the queue\n\nWritten here');
    expect(env.talk.why(A)).toBe('why');
    expect(heard).toHaveBeenCalled();
    env.drafts.chat(A).giveBack({ text: 'Again', images: [], notes: [] });
    expect(env.talk.text(A)).toBe('From the queue\n\nAgain\n\nWritten here');
    stop();
    heard.mockClear();
    env.drafts.chat(A).giveBack({ text: 'Last', images: [], notes: [] });
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('a new session', () => {
  it('starts in that folder with the text as its first message', async () => {
    const env = await setup();
    env.write(null, 'Plan the redesign');
    const wire = env.hold('request');
    void env.talk.send(SHOP, env.hosts);
    await flush();
    expect(env.relay.sent('open').map((m) => m.cwd)).toEqual(['/home/me/shop']);
    expect(env.talk.text(NEW_CHAT)).toBe('Plan the redesign');
    await wire.release();
    expect(env.relay.sent('request').map((m) => [m.session, m.command])).toEqual([['fake-1', { type: 'prompt', message: 'Plan the redesign' }]]);
    expect(env.talk.text(NEW_CHAT)).toBe('');
    expect(env.talk.snapshot()).toMatchObject({ chosen: null, note: { kind: 'sent', text: 'Sent to a new session in shop', open: { sessionId: 'fake-1', cwd: '/home/me/shop' } } });
  });

  it('starts once with a double tap', async () => {
    const env = await setup();
    env.write(null, 'Plan');
    await Promise.all([env.talk.send(SHOP, env.hosts), env.talk.send(SHOP, env.hosts)]);
    expect(env.relay.sent('open')).toHaveLength(1);
    expect(env.prompts()).toEqual(['Plan']);
  });

  it('that can’t start leaves the text where it was, with the reason', async () => {
    const env = await setup();
    env.write(null, 'Plan');
    const wire = env.hold('open');
    void env.talk.send(SHOP, env.hosts);
    await flush();
    env.relay.conn().deliver({ type: 'error', id: wire.held[0].id, message: 'no such folder' });
    await flush();
    expect(env.talk.text(NEW_CHAT)).toBe('Plan');
    expect(env.talk.snapshot()).toMatchObject({ chosen: null, sending: [], note: { kind: 'refused', text: "The session couldn't start on Workstation. Your message is still here. no such folder" } });
    expect(env.prompts()).toEqual([]);
  });

  it('whose answer is lost says that it may have started, and starts no other', async () => {
    const env = await setup();
    env.write(null, 'Plan');
    env.loseAnswers('opened');
    void env.talk.send(SHOP, env.hosts);
    await flush();
    env.clock.advance(15000);
    await flush();
    expect(env.talk.text(NEW_CHAT)).toBe('Plan');
    expect(env.talk.snapshot().note?.text).toMatch(/a session may have started/);
    expect(env.relay.sent('open')).toHaveLength(1);
  });

  it('whose machine is lost before it says so asks to look there first, and keeps the text', async () => {
    const env = await setup();
    env.write(null, 'Plan');
    env.hold('open');
    void env.talk.send(SHOP, env.hosts);
    await flush();
    env.relay.host.dropAll();
    await flush();
    expect(env.talk.text(NEW_CHAT)).toBe('Plan');
    expect(env.talk.snapshot()).toMatchObject({
      chosen: null,
      sending: [],
      note: { kind: 'refused', text: 'The connection to Workstation ended before it said whether the session started. Look there before you send it again: your message is still here.' },
    });
  });

  it('that started but didn’t take the text keeps it, and sending again starts no other', async () => {
    const env = await setup({ refuseCommands: ['prompt'] });
    env.write(null, 'Plan');
    await env.talk.send(SHOP, env.hosts);
    const started = chatKey('box:47471', 'fake-1');
    expect(env.talk.text(NEW_CHAT)).toBe('');
    expect(env.talk.text(started)).toBe('Plan');
    expect(env.talk.snapshot()).toMatchObject({ chosen: { sessionId: 'fake-1', draft: started }, note: { kind: 'refused', text: "The session started on Workstation, but it didn't get your message. Unknown command: prompt", open: { sessionId: 'fake-1' } } });
    await env.talk.send({ machineId: 'm1', sessionId: 'fake-1', title: 'shop' }, env.hosts);
    expect(env.relay.sent('open')).toHaveLength(1);
  });
});

describe('a session that closes', () => {
  it('gives its text back to the field, with nobody chosen, ahead of what was there', async () => {
    const env = await setup();
    env.write(null, 'Already here');
    env.write('a', 'For the form');
    env.talk.follow(env.machines(['b']));
    expect(env.talk.snapshot()).toMatchObject({ chosen: null, note: { kind: 'info', text: 'This session closed.' } });
    expect(env.talk.text(NEW_CHAT)).toBe('For the form\n\nAlready here');
    expect(env.talk.text(A)).toBe('');
  });

  it('stays chosen while its machine is only out of reach', async () => {
    const env = await setup();
    env.write('a', 'For the form');
    env.talk.follow(env.machines([], { state: 'connecting' }));
    expect(env.talk.snapshot().chosen?.sessionId).toBe('a');
    expect(env.talk.text(A)).toBe('For the form');
  });

  it('while its message is on the way gives it back too when it doesn’t arrive', async () => {
    const env = await setup({ refuseCommands: ['prompt'] });
    env.write('a', 'For the form');
    const wire = env.hold('request');
    void env.talk.send(env.session('a'), env.hosts);
    await flush();
    env.talk.follow(env.machines(['b']));
    expect(env.talk.snapshot().chosen).toBeNull();
    await wire.release();
    expect(env.talk.text(NEW_CHAT)).toBe('For the form');
    expect(env.talk.text(A)).toBe('');
  });
});

describe('leaving the screen while a message is on its way', () => {
  it('shows an opened composer no text that may be sent twice, and gives it back there when it fails', async () => {
    const env = await setup({ refuseCommands: ['prompt'] });
    env.write('a', 'For the form');
    const wire = env.hold('request');
    void env.talk.send(env.session('a'), env.hosts);
    expect(env.drafts.chat(A).draft).toBeNull();
    await flush();
    const said = jest.fn();
    env.drafts.chat(A).hear(said);
    await wire.release();
    expect(env.drafts.chat(A).draft).toMatchObject({ text: 'For the form', images: [] });
    expect(said.mock.calls).toEqual([['Not sent: Unknown command: prompt', false]]);
  });

  it('and the app closed, the text is back the next time with its warning', async () => {
    const storage = new MemoryStorage();
    const first = await setup({}, storage);
    first.hold('request');
    first.write('a', 'For the form');
    void first.talk.send(first.session('a'), first.hosts);
    await flush();
    const again = await setup({}, storage);
    expect(again.talk.text(A)).toBe('For the form');
    expect(again.talk.why(A)).toMatch(/the app closed.*Check the conversation before sending it again/);
    const third = await setup({}, storage);
    expect(third.talk.text(NEW_CHAT)).toBe('');
  });

  it('keeps nothing aside once it was sent', async () => {
    const storage = new MemoryStorage();
    const first = await setup({}, storage);
    first.write('a', 'For the form');
    await first.talk.send(first.session('a'), first.hosts);
    await flush();
    const again = await setup({}, storage);
    expect(again.talk.text(A)).toBe('');
  });

  it('a damaged record of what was on its way does not stop the next message', async () => {
    const storage = new MemoryStorage();
    const before = new ChatWorks<PickedImage>({ storage, clock: new FakeClock() });
    await before.load();
    before.chat(chatKey('center', 'out')).write('[{"text":"half');
    await before.flush();
    const { talk, hosts, session, prompts } = await setup({}, storage);
    talk.choose(session('a'), hosts);
    talk.write(A, 'Hello again');
    await talk.send(session('a'), hosts);
    expect(prompts()).toEqual(['Hello again']);
    expect(talk.text(A)).toBe('');
  });
});
