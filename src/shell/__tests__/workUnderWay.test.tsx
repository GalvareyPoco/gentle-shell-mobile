import { act, fireEvent, screen, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { closedKey, NEW_CHAT } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { keepPendingAnswer } from '../../notifications/answers';
import { asksNow } from '../../notifications/live/asks';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { RelayMessage } from '../../relay/protocol';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { setAppLocalVoice } from '../../voice/local/app';
import { fakeVoice, type FakeVoice } from '../../testing/voice/local/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';
import { mountShell } from '../../testing/shell/testShell';

const DRAFTS = 'gentle-shell-mobile/drafts/v1';
const box = (session: string) => JSON.stringify(['box:47471', session]);
const mockStored = new Map<string, string>([
  [
    DRAFTS,
    JSON.stringify([
      { key: box('kept'), text: 'Written in 0.1.5', editedAt: 1 },
      { key: box('files'), text: 'See the report', editedAt: 2, files: ['report.pdf'] },
      { key: JSON.stringify([box('kept'), 'helper']), text: 'For the subagent', editedAt: 3 },
      { key: JSON.stringify(['center', 'out']), text: JSON.stringify([{ text: 'On its way', draft: box('going') }]), editedAt: 4 },
    ]),
  ],
]);
let mockReading: Promise<void> = Promise.resolve();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async (key: string) => mockStored.get(key) ?? null, setItem: async (key: string, value: string) => void mockStored.set(key, value) },
}));
jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: class {
    async base64() {
      await mockReading;
      return 'QUJD';
    }
  },
}));

const BASE = 'whisper-base';
const PHOTO = { type: 'image', mimeType: 'image/png', data: 'QUJD' };
const REFUSED = 'the agent is busy';

let stop: (() => void) | null = null;
let fake: FakeVoice;
beforeEach(async () => {
  mockReading = Promise.resolve();
  fake = fakeVoice({ installed: [BASE] });
  await fake.voice.store.select(BASE);
  setAppLocalVoice(fake.voice);
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  await act(async () => fake.voice.transcriber.shutdown());
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
});

let round = 0;

async function shell(ids: [string, string, ...string[]] = [`form-${++round}`, `docs-${round}`]) {
  const [first, second] = ids;
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const session = (id: string) => ({ id, title: `The ${id}`, cwd: '/home/me/shop', state: 'idle', since: 1 });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: ids.map(session) }));
  const lapHost = transport.addHost('lap', 47471, new FakeHost({ sessions: [session(first)] }));
  const machines = await MachineStore.load(new MemoryStorage());
  const boxId = (await machines.add({ name: 'Workstation', address: 'box' })).id;
  const lapId = (await machines.add({ name: 'Laptop', address: 'lap' })).id;
  const fleet = new Fleet({ store: machines, transport });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: lapId, sessionId: first, title: 'The other' });
  tabs.open({ machineId: boxId, sessionId: second, title: 'Second' });
  tabs.open({ machineId: boxId, sessionId: first, title: 'First' });
  const { center } = await mountShell(fleet, tabs);
  await pump();
  const show = async (key: string | null) => {
    await act(async () => tabs.activate(key));
    await pump();
  };
  const connection = (name: string) => transport.connections.find((c) => c.host === name)!;
  const typeOf = (m: RelayMessage) => String((m.command as RelayMessage | undefined)?.type);
  const hold = (type: string, machine = 'box') => {
    const conn = connection(machine);
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (m) => (typeOf(m) === type ? void held.push(m) : handle(m));
    return async (taken: boolean, at = 0) => {
      const [message] = held.splice(at, 1) as [RelayMessage];
      const record = { type: 'response', command: type, success: false, error: REFUSED };
      await act(async () => (taken ? handle(message) : conn.deliver({ type: 'response', session: message.session, id: message.id, record })));
      await pump();
    };
  };
  const sent = () =>
    transport
      .sent('request')
      .filter((m) => ['prompt', 'steer', 'follow_up'].includes(typeOf(m)))
      .map((m) => [m.session, ...['message', 'images'].map((part) => (m.command as RelayMessage)[part]).filter(Boolean)]);
  const choose = async (sessionId: string | null, subagent?: { id: string; agent: string; task: string; state: string }) => {
    await show(null);
    await act(async () => center.talk.choose(sessionId === null ? null : { machineId: boxId, sessionId, title: `The ${sessionId}` }, subagent as never));
    await pump();
  };
  return { host, lapHost, first, second, form: tabKey(boxId, first), docs: tabKey(boxId, second), otherForm: tabKey(lapId, first), tabs, show, choose, hold, sent, answers: () => transport.sent('answer') };
}
type Env = Awaited<ReturnType<typeof shell>>;

const composer = () => screen.getByLabelText('Message to the agent');
const field = () => screen.getByTestId('center-field');
const press = async (label: string) => {
  await act(async () => void fireEvent.press(screen.getByLabelText(label)));
  await pump();
};
const type = async (text: string, where = composer()) => {
  await fireEvent.changeText(where, text);
  await pump();
};
const visit = async (env: Env, key: string) => {
  await env.show(key);
  return composer().props.value as string;
};
const twice = async (env: Env, key: string, text: string, elsewhere = env.docs) => {
  expect(await visit(env, key)).toBe(text);
  await env.show(elsewhere);
  expect(await visit(env, key)).toBe(text);
};
const working = async (env: Env) => {
  await type('Begin');
  await press('Send');
  await act(() => env.host.conversation(env.first).playUntil('text_delta'));
  await pump();
};
const pickPhoto = async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///photo.png', width: 800, height: 600, mimeType: 'image/png', fileSize: 1000, fileName: 'photo.png' }] });
  await press('Attach images');
};
const HELPER = { id: 'helper', agent: 'worker', task: 'Tests', state: 'running' };

describe('what 0.1.5 left stored', () => {
  it('is read: the texts, the names of files, a subagent’s text and what was on its way', async () => {
    const env = await shell(['kept', 'files', 'going']);
    expect(composer().props.value).toBe('Written in 0.1.5');
    expect(await visit(env, env.docs)).toBe('See the report');
    expect(screen.getByRole('alert')).toHaveTextContent('These files were attached but not sent, and they were not kept: report.pdf. Attach them again.');
    await env.choose('kept', HELPER);
    expect(field().props.value).toBe('For the subagent');
    await act(async () => stop?.());
    await screen.unmount();
    const again = await shell(['going', 'files']);
    expect(await visit(again, again.form)).toBe('On its way');
    expect(screen.getByRole('alert')).toHaveTextContent(/the app closed.*Check the conversation before sending it again/);
  });

  it('is written the same way, with its session’s title', async () => {
    const env = await shell();
    await type('To be stored');
    await env.show(env.docs);
    const saved = JSON.parse(mockStored.get(DRAFTS)!) as { key: string }[];
    expect(saved.find(({ key }) => key === box(env.first))).toEqual({ key: box(env.first), text: 'To be stored', title: `The ${env.first}`, cwd: '/home/me/shop', editedAt: expect.any(Number) });
  });

  it('keeps aside what the Command center has on its way, until it is taken', async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await env.choose(env.first);
    await type('Carry on', field());
    await press('Send');
    const aside = () => (JSON.parse(mockStored.get(DRAFTS)!) as { key: string; text: string }[]).find(({ key }) => key === JSON.stringify(['center', 'out']));
    expect(JSON.parse(aside()!.text)).toEqual([{ text: 'Carry on', draft: box(env.first), title: `The ${env.first}`, cwd: '/home/me/shop' }]);
    await answer(true);
    expect(aside()).toBeUndefined();
  });
});

describe('a chat left while its message goes out', () => {
  it.each([
    ['its composer', false],
    ['the Command center', true],
  ])('taken after leaving, from %s: it went once and nothing of it stays', async (_from, center) => {
    const env = await shell();
    const answer = env.hold('prompt');
    if (center) await env.choose(env.first);
    await type('Fix it', center ? field() : composer());
    await press('Send');
    await env.show(env.docs);
    await answer(true);
    await twice(env, env.form, '');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(env.sent()).toEqual([[env.first, 'Fix it']]);
  });

  it.each([
    ['its composer', false],
    ['the Command center', true],
  ])('refused after leaving, from %s: it is back once, with why', async (_from, center) => {
    const env = await shell();
    const answer = env.hold('prompt');
    if (center) await env.choose(env.first);
    await type('Fix it', center ? field() : composer());
    await press('Send');
    await env.show(env.docs);
    await answer(false);
    expect(composer().props.value).toBe('');
    expect(screen.queryByText(new RegExp(REFUSED))).toBeNull();
    expect(await visit(env, env.form)).toBe('Fix it');
    expect(screen.getAllByText(new RegExp(REFUSED))).toHaveLength(1);
    expect(env.sent()).toHaveLength(1);
  });

  it('with a photo, refused: the photo is back too, and goes once with the next try', async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await pickPhoto();
    await type('Look');
    await press('Send');
    await env.show(env.docs);
    await answer(false);
    await env.show(env.form);
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
    await press('Send');
    await answer(true);
    expect(composer().props.value).toBe('');
    expect(screen.queryByLabelText(/^Remove image/)).toBeNull();
    expect(env.sent()).toEqual([[env.first, 'Look', [PHOTO]], [env.first, 'Look', [PHOTO]]]);
  });
});

describe('Send tapped again while the same message is still on its way', () => {
  it.each([
    ['taken', true],
    ['refused', false],
  ])('its chat left and opened again: it goes once; %s', async (_how, taken) => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('Fix it');
    await press('Send');
    await env.show(env.docs);
    await env.show(env.form);
    expect(screen.getByLabelText('Send').props.accessibilityState).toEqual({ disabled: true });
    await press('Send');
    expect(env.sent()).toEqual([[env.first, 'Fix it']]);
    await answer(taken);
    expect(composer().props.value).toBe(taken ? '' : 'Fix it');
    if (taken) return;
    await press('Send');
    expect(env.sent()).toHaveLength(2);
  });

  it.each([
    ['taken', true],
    ['refused', false],
  ])('from the Command center: it goes once, and shows there as on its way; %s', async (_how, taken) => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('Fix it');
    await press('Send');
    await env.choose(env.first);
    expect(field().props).toMatchObject({ value: 'Fix it', editable: false });
    await press('Send');
    expect(env.sent()).toEqual([[env.first, 'Fix it']]);
    await answer(taken);
    expect(field().props).toMatchObject({ value: taken ? '' : 'Fix it', editable: true });
    if (!taken) expect(screen.getByTestId('center-note')).toHaveTextContent(new RegExp(REFUSED));
  });

  it('a text changed since is another message, and can go', async () => {
    const env = await shell();
    env.hold('prompt');
    await type('Fix it');
    await press('Send');
    await env.show(env.docs);
    await env.show(env.form);
    await type('Fix it, please');
    await press('Send');
    expect(env.sent()).toEqual([[env.first, 'Fix it'], [env.first, 'Fix it, please']]);
  });
});

describe('what ends after its chat was left', () => {
  it('a photo still being read ends in its own chat, once', async () => {
    const env = await shell();
    let ready!: () => void;
    mockReading = new Promise((resolve) => (ready = resolve));
    await type('Look');
    await pickPhoto();
    await env.show(env.docs);
    await act(async () => ready());
    await pump();
    expect(screen.queryByLabelText(/^Remove image/)).toBeNull();
    expect(await visit(env, env.form)).toBe('Look');
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
    await env.show(env.docs);
    await env.show(env.form);
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
  });

  it('a dictation ends in its own chat, after the photo and the text it had', async () => {
    const env = await shell();
    await pickPhoto();
    await type('Look at');
    await press('Voice dictation');
    await env.show(env.docs);
    await act(async () => fake.speech.answer('the form'));
    await pump();
    expect(composer().props.value).toBe('');
    await twice(env, env.form, 'Look at the form');
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
  });
});

describe('a queued message', () => {
  const queued = async () => {
    const env = await shell();
    await working(env);
    await pickPhoto();
    await type('And this');
    await press('Steer the running agent');
    expect(composer().props.value).toBe('');
    return env;
  };

  it('taken back to edit it, its chat left meanwhile: text and photo wait there once', async () => {
    const env = await queued();
    const answer = env.hold('clear_queue');
    await press('Queued: And this. Edit');
    await env.show(env.docs);
    await answer(true);
    expect(composer().props.value).toBe('');
    await twice(env, env.form, 'And this');
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
    expect(env.sent()).toEqual([[env.first, 'Begin'], [env.first, 'And this', [PHOTO]]]);
  });

  it('taken back to edit it goes ahead of what was being written', async () => {
    const env = await queued();
    await type('Written since');
    await press('Queued: And this. Edit');
    expect(composer().props.value).toBe('And this\n\nWritten since');
    await twice(env, env.form, 'And this\n\nWritten since');
  });

  it('taken back by a stop, its chat left meanwhile: text and photo wait there once', async () => {
    const env = await queued();
    const answer = env.hold('clear_queue');
    await press('Stop the agent');
    await env.show(env.docs);
    await answer(true);
    await twice(env, env.form, 'And this');
    expect(screen.getAllByLabelText(/^Remove image/)).toHaveLength(1);
    expect(env.sent()).toHaveLength(2);
  });
});

describe('two at once', () => {
  it('two chats with a message out each: every answer reaches its own', async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('For the first');
    await press('Send');
    await env.show(env.docs);
    await type('For the second');
    await press('Send');
    await answer(false, 1);
    await answer(true, 0);
    expect(composer().props.value).toBe('For the second');
    await twice(env, env.form, '');
    await twice(env, env.docs, 'For the second', env.form);
    expect(env.sent()).toEqual([[env.first, 'For the first'], [env.second, 'For the second']]);
  });

  it('the same session id on two machines: each keeps its own', async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('For the box');
    await press('Send');
    await env.show(env.otherForm);
    expect(composer().props.value).toBe('');
    await type('For the lap');
    await answer(true);
    expect(composer().props.value).toBe('For the lap');
    await twice(env, env.form, '');
    expect(await visit(env, env.otherForm)).toBe('For the lap');
  });

  it('a subagent’s text is its own, and goes to its session once', async () => {
    const env = await shell();
    await type('For the session');
    await env.choose(env.first, HELPER);
    expect(field().props.value).toBe('');
    await type('For the helper', field());
    await env.choose(env.first);
    expect(field().props.value).toBe('For the session');
    await env.choose(env.first, HELPER);
    await press('Send');
    expect(field().props.value).toBe('');
    expect(env.sent()).toEqual([[env.first, 'About your subagent worker (Tests): For the helper']]);
    expect(await visit(env, env.form)).toBe('For the session');
  });
});

describe('a draft changed from outside', () => {
  it('shows in the Command center’s field while its session is chosen', async () => {
    const env = await shell();
    await env.choose(env.first);
    await act(async () => appChats().chat(box(env.first)).write('From elsewhere'));
    await pump();
    expect(field().props.value).toBe('From elsewhere');
    await env.choose(null);
    await act(async () => appChats().chat(NEW_CHAT).write('Also from elsewhere'));
    await pump();
    expect(field().props.value).toBe('Also from elsewhere');
  });
});

describe('an answer given in a notification', () => {
  it('shows chosen on its question in the session’s screen, and is sent only when tapped', async () => {
    const env = await shell();
    const [machineId] = env.form.split('/') as [string];
    await type('Please confirm before you run it');
    await press('Send');
    keepPendingAnswer(machineId, env.first, { questionId: 'q-1', confirmed: true });
    await act(() => env.host.conversation(env.first).playUntil('extension_ui_request'));
    await pump();
    expect(asksNow().get(env.form)).toEqual({ questionId: 'q-1', kind: 'confirm' });
    const dialog = within(screen.getByLabelText('Question from the agent'));
    expect(dialog.getByLabelText('Yes').props.accessibilityState).toMatchObject({ selected: true });
    expect(env.answers()).toEqual([]);
    await act(async () => void fireEvent.press(dialog.getByLabelText('Yes')));
    await pump();
    expect(env.answers()).toEqual([{ type: 'answer', session: env.first, id: 'q-1', confirmed: true }]);
  });
});

describe('a warning in the Command center', () => {
  it('stays while it is read, and is not there on the next visit', async () => {
    const env = await shell();
    await env.show(null);
    await act(async () => appChats().chat(box(env.first)).giveBack({ text: 'Fix it', images: [], notes: ['It came back'] }));
    await env.choose(env.first);
    expect(screen.getByTestId('center-note')).toHaveTextContent('It came back');
    await pump();
    expect(screen.getByTestId('center-note')).toHaveTextContent('It came back');
    await env.choose(env.second);
    await env.choose(env.first);
    expect(field().props.value).toBe('Fix it');
    expect(screen.queryByText('It came back')).toBeNull();
    expect(await visit(env, env.form)).toBe('Fix it');
    expect(screen.queryByText('It came back')).toBeNull();
  });
});

describe('a session that closes', () => {
  it('chosen in the Command center: its text is kept apart from the field, with nobody chosen', async () => {
    const env = await shell();
    await env.choose(env.first);
    await type('Keep me', field());
    await act(async () => env.host.setSessions(env.host.sessions.filter(({ id }) => id !== env.first)));
    await pump();
    expect(field().props.value).toBe('');
    expect(appChats().chat(closedKey(box(env.first))).draft?.text).toBe('Keep me');
    expect(screen.getByTestId('center-note')).toHaveTextContent(`The session “The ${env.first}” closed.`);
    expect(env.sent()).toEqual([]);
  });

  it('its tab closed with a text in it: the text is there when it opens again', async () => {
    const env = await shell();
    await type('Keep me');
    await act(async () => env.tabs.close(env.form));
    await pump();
    await act(async () => env.tabs.open({ machineId: env.form.split('/')[0]!, sessionId: env.first, title: 'First' }));
    await pump();
    expect(composer().props.value).toBe('Keep me');
  });
});
