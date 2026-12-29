import { act, fireEvent, screen, within, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { appBrowser } from '../../browser/store';
import { chatKey } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { RelayMessage } from '../../relay/protocol';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { setAppLocalVoice } from '../../voice/local/app';
import { deferred } from '../../testing/voice/local/fakes';
import { fakeVoice, type FakeVoice } from '../../testing/voice/local/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const BASE = 'whisper-base';
const NOT_TRANSCRIBED = 'Dictation stopped unexpectedly.';
const FORM = chatKey('box:47471', 'form');
const DOCS = chatKey('box:47471', 'docs');
const OTHER_FORM = chatKey('lap:47471', 'form');

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let fake: FakeVoice;
let appStates: ((state: string) => void)[];
let spy: jest.SpyInstance;
beforeEach(async () => {
  back = fakeBack();
  appStates = [];
  spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    appStates.push(fn);
    return { remove: () => void appStates.splice(appStates.indexOf(fn), 1) };
  }) as unknown as typeof AppState.addEventListener);
  fake = fakeVoice({ installed: [BASE] });
  await fake.voice.store.select(BASE);
  setAppLocalVoice(fake.voice);
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
  for (const key of [FORM, DOCS, OTHER_FORM]) appChats().chat(key).clear();
});
afterEach(async () => {
  await act(async () => [...appBrowser().snapshot().pages].forEach((page) => appBrowser().close(page.id)));
  await act(async () => stop?.());
  stop = null;
  for (const job of fake.speech.jobs) job.end.resolve({ result: '', isAborted: true });
  await act(async () => fake.voice.transcriber.shutdown());
  spy.mockRestore();
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
  back.restore();
  await restoreWindow();
});

async function shell() {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const session = (id: string, title: string) => ({ id, title, cwd: '/home/me/shop', state: 'idle', since: 1 });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: [session('form', 'Fix the form'), session('docs', 'Write the docs')] }));
  transport.addHost('lap', 47471, new FakeHost({ sessions: [session('form', 'The other form')] }));
  const machines = await MachineStore.load(new MemoryStorage());
  const box = (await machines.add({ name: 'Workstation', address: 'box' })).id;
  const lap = (await machines.add({ name: 'Laptop', address: 'lap' })).id;
  const fleet = new Fleet({ store: machines, transport });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: lap, sessionId: 'form', title: 'The other form' });
  tabs.open({ machineId: box, sessionId: 'docs', title: 'Write the docs' });
  tabs.open({ machineId: box, sessionId: 'form', title: 'Fix the form' });
  const { center } = await mountShell(fleet, tabs);
  await pump();
  const show = async (key: string | null) => {
    await act(async () => tabs.activate(key));
    await pump();
  };
  return {
    tabs,
    form: tabKey(box, 'form'),
    docs: tabKey(box, 'docs'),
    otherForm: tabKey(lap, 'form'),
    show,
    talk: center.talk,
    fleet,
    host,
    box,
    detached: () => transport.sent('detach').filter((m) => m.session === 'form').length,
    hold: (...types: string[]) => {
      const conn = transport.connections.find((c) => c.host === 'box')!;
      const handle = conn.onSend!;
      const held: RelayMessage[] = [];
      const typeOf = (m: RelayMessage) => String((m.command as RelayMessage | undefined)?.type);
      conn.onSend = (m) => (types.includes(typeOf(m)) ? void held.push(m) : handle(m));
      return async (taken: boolean, at = 0) => {
        const [message] = held.splice(at, 1) as [RelayMessage];
        const record = { type: 'response', command: typeOf(message), success: false, error: 'the agent is busy' };
        await act(async () => (taken ? handle(message) : conn.deliver({ type: 'response', session: message.session, id: message.id, record })));
        await pump();
      };
    },
    prompts: () => transport.sent('request').filter((m) => (m.command as RelayMessage).type === 'prompt'),
  };
}

const composer = () => screen.getByLabelText('Message to the agent');
const press = async (label: string) => {
  await act(async () => void fireEvent.press(screen.getByLabelText(label)));
  await pump();
};
const type = async (text: string) => {
  await fireEvent.changeText(composer(), text);
  await fireEvent(composer(), 'selectionChange', { nativeEvent: { selection: { start: text.length, end: text.length } } });
};
const record = () => press('Voice dictation');
const transcribe = async () => {
  await record();
  await press('Stop and transcribe');
};
const heard = async (text: string, job = fake.speech.jobs.length - 1) => {
  await act(async () => fake.speech.jobs[job]!.end.resolve({ result: text, isAborted: false }));
  await pump();
};
const appGoes = async (state: string) => {
  await act(async () => [...appStates].forEach((fn) => fn(state)));
  await pump();
};
const fail = async () => {
  await act(async () => fake.speech.jobs.at(-1)!.end.reject(new Error('oom')));
  await pump();
};
const goBack = async () => {
  await act(async () => void back.press());
  await pump();
};
const openPage = async () => {
  await act(async () => void appBrowser().openUser('https://example.com/'));
  await pump();
  return async () => {
    await act(async () => appBrowser().hideAll());
    await pump();
  };
};
const draft = (key: string) => appChats().chat(key).draft?.text ?? '';
const nothingLeft = () => {
  expect([...fake.recorder.files]).toEqual([]);
  expect(fake.recorder.capturing).toBe(false);
};

describe('going away while it transcribes', () => {
  it('to another chat: the text ends once in the draft of its own session, never in the one shown', async () => {
    const env = await shell();
    await type('Look at');
    await transcribe();
    await env.show(env.docs);
    expect(fake.speech.jobs[0]!.stops).toBe(0);
    await type('Something else');
    await heard('the login form');
    expect(composer().props.value).toBe('Something else');
    expect(draft(FORM)).toBe('Look at the login form');
    expect(draft(OTHER_FORM)).toBe('');
    await env.show(env.form);
    expect(composer().props.value).toBe('Look at the login form');
    expect(screen.queryByText('Transcribing…')).toBeNull();
    await env.show(env.docs);
    await env.show(env.form);
    expect(composer().props.value).toBe('Look at the login form');
    expect(env.prompts()).toEqual([]);
    nothingLeft();
  });

  it('to the Command center: what was written there meanwhile stays, and the text shows after it at once', async () => {
    const env = await shell();
    await transcribe();
    await env.show(null);
    await act(async () => env.talk.choose({ machineId: env.box, sessionId: 'form', title: 'Fix the form' }, env.fleet));
    await fireEvent.changeText(screen.getByTestId('center-field'), 'Edited meanwhile');
    await heard('and dictated');
    expect(screen.getByTestId('center-field').props.value).toBe('Edited meanwhile and dictated');
    expect(draft(FORM)).toBe('Edited meanwhile and dictated');
    expect(env.prompts()).toEqual([]);
    nothingLeft();
  });

  it('with the same session id on another machine: only the one where it was dictated gets it', async () => {
    const env = await shell();
    await transcribe();
    await env.show(env.otherForm);
    expect(screen.queryByText('Transcribing…')).toBeNull();
    await heard('for the box');
    expect(composer().props.value).toBe('');
    expect(draft(OTHER_FORM)).toBe('');
    expect(draft(FORM)).toBe('for the box');
    nothingLeft();
  });
});

describe('going away while it records', () => {
  it.each([
    ['another chat', async (env: Awaited<ReturnType<typeof shell>>) => env.show(env.docs)],
    ['the Command center', async (env: Awaited<ReturnType<typeof shell>>) => env.show(null)],
    ['a screen of the shell that covers it', async () => press('Search')],
  ])('to %s: the microphone stops at once and what was said ends in its draft', async (_where, go) => {
    const env = await shell();
    await type('Look at');
    await record();
    expect(fake.recorder.capturing).toBe(true);
    await go(env);
    expect(fake.recorder.log).toEqual(['start', 'stop']);
    expect(fake.recorder.levelListeners.size).toBe(0);
    await heard('the form');
    expect(draft(FORM)).toBe('Look at the form');
    expect(draft(DOCS)).toBe('');
    expect(env.prompts()).toEqual([]);
    nothingLeft();
  });

  it('to the browser page, which covers it on a phone: the same, and it stays off until the mic is tapped again', async () => {
    await shell();
    await record();
    const closePage = await openPage();
    expect(screen.getByTestId('browser-sheet')).toBeTruthy();
    expect(fake.recorder.log).toEqual(['start', 'stop']);
    await heard('the form');
    await closePage();
    expect(composer().props.value).toBe('the form');
    nothingLeft();
    await record();
    expect(fake.recorder.capturing).toBe(true);
  });

  it('to a page floating on a wide window, which leaves the chat in sight: it goes on', async () => {
    await setWindow(1200);
    await shell();
    await record();
    await openPage();
    expect(screen.getByTestId('browser-floating')).toBeTruthy();
    expect(fake.recorder.capturing).toBe(true);
    await press('Cancel dictation');
  });

  it('unfolding the device: the microphone stops and what was said ends in the draft', async () => {
    await shell();
    await record();
    await setWindow(1200);
    await pump();
    expect(fake.recorder.log).toEqual(['start', 'stop']);
    expect(screen.getByText('Transcribing…')).toBeTruthy();
    await heard('the form');
    expect(composer().props.value).toBe('the form');
    nothingLeft();
  });

  it('with the sidebar drawer over a part of the chat: it goes on', async () => {
    await shell();
    await record();
    await act(async () => void fireEvent.press(screen.getByTestId('workspace-chip')));
    await pump();
    expect(screen.getByTestId('drawer-scrim-left')).toBeTruthy();
    expect(fake.recorder.capturing).toBe(true);
    await press('Cancel dictation');
  });

  it('while the permission is asked: nothing records, then or later', async () => {
    const env = await shell();
    const answer = deferred<boolean>();
    fake.recorder.answer = () => answer.promise;
    await record();
    await env.show(env.docs);
    await act(async () => answer.resolve(true));
    await pump();
    await env.show(env.form);
    expect(fake.recorder.log).toEqual([]);
    expect(screen.queryByTestId('dictation-line')).toBeNull();
  });
});

describe('back in that chat', () => {
  it('says it still transcribes, and the text goes at the cursor of what was written since', async () => {
    const env = await shell();
    await transcribe();
    await env.show(env.docs);
    expect(screen.queryByText('Transcribing…')).toBeNull();
    await env.show(env.form);
    expect(screen.getByText('Transcribing…')).toBeTruthy();
    await fireEvent.changeText(composer(), 'Fix now');
    await fireEvent(composer(), 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } });
    await heard('the form');
    expect(composer().props.value).toBe('Fix the form now');
    expect(screen.queryByText('Transcribing…')).toBeNull();
    await env.show(env.docs);
    expect(draft(FORM)).toBe('Fix the form now');
    nothingLeft();
  });

  it('Cancel discards it', async () => {
    const env = await shell();
    await type('Mine');
    await transcribe();
    await env.show(env.docs);
    await env.show(env.form);
    await press('Cancel dictation');
    expect(fake.speech.jobs[0]!.stops).toBe(1);
    await heard('late');
    expect(composer().props.value).toBe('Mine');
    expect(draft(FORM)).toBe('Mine');
    expect(screen.queryByRole('alert')).toBeNull();
    nothingLeft();
  });

  it('a failure while away is said there, once seen no more, and never elsewhere', async () => {
    const env = await shell();
    await type('Mine');
    await transcribe();
    await env.show(env.docs);
    await act(async () => fake.speech.jobs[0]!.end.reject(new Error('oom')));
    await pump();
    expect(screen.queryByRole('alert')).toBeNull();
    nothingLeft();
    await env.show(env.form);
    expect(screen.getByRole('alert')).toHaveTextContent(/dictat|transcri/i);
    expect(composer().props.value).toBe('Mine');
    await env.show(env.docs);
    await env.show(env.form);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a failure while something is over the chat', () => {
  it.each([
    ['the browser page', openPage],
    [
      'the sidebar drawer',
      async () => {
        await act(async () => void fireEvent.press(screen.getByTestId('workspace-chip')));
        await pump();
        return goBack;
      },
    ],
    [
      'a sheet',
      async () => {
        await press('Menu');
        return goBack;
      },
    ],
  ])('%s, and then another chat: it is said on return, and once seen no more', async (_what, cover) => {
    const env = await shell();
    await transcribe();
    const uncover = await cover();
    await fail();
    await env.show(env.docs);
    await uncover();
    expect(screen.queryByText(NOT_TRANSCRIBED)).toBeNull();
    await env.show(env.form);
    expect(screen.getByText(NOT_TRANSCRIBED)).toBeTruthy();
    await env.show(env.docs);
    await env.show(env.form);
    expect(screen.queryByText(NOT_TRANSCRIBED)).toBeNull();
  });

  it('seen before the drawer opened: it is not said again', async () => {
    const env = await shell();
    await transcribe();
    await fail();
    expect(screen.getByText(NOT_TRANSCRIBED)).toBeTruthy();
    await act(async () => void fireEvent.press(screen.getByTestId('workspace-chip')));
    await pump();
    await env.show(env.docs);
    await env.show(env.form);
    expect(screen.queryByText(NOT_TRANSCRIBED)).toBeNull();
  });
});

describe('a message still on its way when words are dictated after it', () => {
  const sendAndDictate = async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('hello');
    await press('Send');
    await record();
    return { env, answer };
  };

  it('taken after its chat was left: only the words stay', async () => {
    const { env, answer } = await sendAndDictate();
    await env.show(env.docs);
    await heard('more');
    await answer(true);
    expect(draft(FORM)).toBe('more');
    expect(composer().props.value).toBe('');
    await env.show(env.form);
    expect(composer().props.value).toBe('more');
    expect(env.prompts()).toHaveLength(1);
  });

  it('taken with its chat still open: only the words stay', async () => {
    const { answer } = await sendAndDictate();
    await press('Stop and transcribe');
    await heard('more');
    await answer(true);
    expect(composer().props.value).toBe('more');
    expect(draft(FORM)).toBe('more');
  });

  it('taken once back in its chat: only the words stay, there too', async () => {
    const { env, answer } = await sendAndDictate();
    await env.show(env.docs);
    await heard('more');
    await env.show(env.form);
    expect(composer().props.value).toBe('hello more');
    await answer(true);
    expect(composer().props.value).toBe('more');
    expect(draft(FORM)).toBe('more');
  });

  it('taken before the words come: only the words stay', async () => {
    const { env, answer } = await sendAndDictate();
    await env.show(env.docs);
    await answer(true);
    await heard('more');
    expect(draft(FORM)).toBe('more');
  });

  it.each([
    ['its chat left', true],
    ['its chat open', false],
  ])('refused, %s: the text and the words stay, once each', async (_where, leaves) => {
    const { env, answer } = await sendAndDictate();
    if (leaves) await env.show(env.docs);
    else await press('Stop and transcribe');
    await heard('more');
    await answer(false);
    if (leaves) await env.show(env.form);
    expect(composer().props.value).toBe('hello more');
    expect(draft(FORM)).toBe('hello more');
  });

  it('the same words dictated as were sent stay', async () => {
    const { env, answer } = await sendAndDictate();
    await env.show(env.docs);
    await heard('hello');
    await answer(true);
    expect(draft(FORM)).toBe('hello');
  });

  it('the same text typed again on purpose stays', async () => {
    const { env, answer } = await sendAndDictate();
    await press('Cancel dictation');
    await env.show(env.docs);
    await env.show(env.form);
    await type('');
    await type('hello');
    await answer(true);
    expect(composer().props.value).toBe('hello');
    expect(draft(FORM)).toBe('hello');
  });

  it('sent from the Command center meanwhile: neither answer brings back or takes what the other left', async () => {
    const { env, answer } = await sendAndDictate();
    await env.show(null);
    await heard('more');
    await act(async () => env.talk.choose({ machineId: env.box, sessionId: 'form', title: 'Fix the form' }, env.fleet));
    await answer(true);
    const field = () => screen.getByTestId('center-field').props.value;
    expect(field()).toBe('more');
    await act(() => env.host.conversation('form').playAll());
    await pump();
    await press('Send');
    await answer(true);
    expect(field()).toBe('');
    expect(draft(FORM)).toBe('');
    expect(env.prompts().map((m) => (m.command as RelayMessage).message)).toEqual(['hello', 'more']);
  });
});

describe('a later message that includes one still on its way', () => {
  const both = async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('hello');
    await press('Send');
    await record();
    await env.show(env.docs);
    await heard('more');
    await env.show(env.form);
    await press('Send');
    expect(env.prompts().map((m) => (m.command as RelayMessage).message)).toEqual(['hello', 'hello more']);
    return { env, answer };
  };

  describe.each([
    ['its chat open', false],
    ['its chat left', true],
  ])('%s', (_where, leaves) => {
    it.each([
      ['the first taken, then the second refused', [[true, 0], [false, 0]], 'more'],
      ['the second refused, then the first taken', [[false, 1], [true, 0]], 'more'],
      ['the first refused, then the second taken', [[false, 0], [true, 0]], ''],
      ['both refused', [[false, 0], [false, 0]], 'hello more'],
    ] as [string, [boolean, number][], string][])('%s', async (_what, answers, left) => {
      const { env, answer } = await both();
      if (leaves) await env.show(env.docs);
      for (const [taken, at] of answers) await answer(taken, at);
      expect(draft(FORM)).toBe(left);
      if (leaves) await env.show(env.form);
      expect(composer().props.value).toBe(left);
    });
  });

  it('refused after the person wrote something else: that stays', async () => {
    const { env, answer } = await both();
    await type('Something else');
    await answer(true);
    await answer(false);
    expect(composer().props.value).toBe('Something else');
    expect(draft(FORM)).toBe('Something else');
    expect(env.prompts()).toHaveLength(2);
  });
});

describe('a ! command', () => {
  const run = async (...held: string[]) => {
    const env = await shell();
    const answer = env.hold('bash', ...held);
    await type('!sleep 900');
    await press('Send');
    return { env, answer };
  };

  it('that runs for long is out of the draft once the machine has it, and holds the session no longer', async () => {
    const { env } = await run();
    await waitFor(() => expect(draft(FORM)).toBe(''));
    await waitFor(() => expect(composer().props.value).toBe(''));
    await env.show(env.docs);
    expect(env.detached()).toBe(1);
    await env.show(env.form);
    expect(composer().props.value).toBe('');
  });

  it('with words dictated behind it, its chat left before the machine says it has it: only the words stay', async () => {
    const { env, answer } = await run('get_state');
    await record();
    await env.show(env.docs);
    await heard('and then');
    expect(env.detached()).toBe(0);
    await answer(true, 1);
    await waitFor(() => expect(env.detached()).toBe(1));
    await waitFor(() => expect(draft(FORM)).toBe('and then'));
  });

  it('refused after its chat was left: it comes back, with the words and why', async () => {
    const { env, answer } = await run('get_state');
    await record();
    await env.show(env.docs);
    await heard('and then');
    await answer(false);
    await env.show(env.form);
    expect(composer().props.value).toBe('!sleep 900 and then');
    expect(screen.getAllByText('the agent is busy')).toHaveLength(1);
  });

  it('refused once its chat was left and opened again: it comes back, and why is said once', async () => {
    const { env, answer } = await run('get_state');
    await env.show(env.docs);
    await env.show(env.form);
    await answer(false);
    expect(composer().props.value).toBe('!sleep 900');
    expect(screen.getAllByText('the agent is busy')).toHaveLength(1);
  });

  it('refused with its chat open: its card says why, and the draft is clear', async () => {
    const { answer } = await run('get_state');
    await answer(false);
    expect(composer().props.value).toBe('');
    expect(draft(FORM)).toBe('');
    expect(screen.getByText('the agent is busy')).toBeTruthy();
  });
});

describe('a message refused after its chat was left', () => {
  it.each([
    ['another chat', false],
    ['another chat and back', true],
  ])('says why once, on return: left to %s', async (_where, returns) => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('hello');
    await press('Send');
    await env.show(env.docs);
    if (returns) await env.show(env.form);
    await answer(false);
    if (!returns) {
      expect(screen.queryByText('the agent is busy')).toBeNull();
      await env.show(env.form);
    }
    expect(composer().props.value).toBe('hello');
    expect(screen.getAllByText('the agent is busy')).toHaveLength(1);
    await type('hello again');
    await env.show(env.docs);
    await env.show(env.form);
    expect(screen.queryByText('the agent is busy')).toBeNull();
  });

  it('says it once with its chat open', async () => {
    const env = await shell();
    const answer = env.hold('prompt');
    await type('hello');
    await press('Send');
    await answer(false);
    expect(screen.getAllByText('the agent is busy')).toHaveLength(1);
  });
});

describe('another dictation meanwhile', () => {
  it('waits for the first one, and each text ends in its own draft', async () => {
    const env = await shell();
    await transcribe();
    await env.show(env.docs);
    await transcribe();
    expect(fake.speech.jobs).toHaveLength(1);
    expect(screen.getByText('Transcribing…')).toBeTruthy();
    await heard('for the form', 0);
    expect(fake.speech.jobs).toHaveLength(2);
    expect(screen.getByText('Transcribing…')).toBeTruthy();
    await heard('for the docs', 1);
    expect(composer().props.value).toBe('for the docs');
    expect(draft(FORM)).toBe('for the form');
    nothingLeft();
  });

  it('started while the first recording is still closing: waits for the microphone', async () => {
    const env = await shell();
    const closing = deferred<void>();
    const stopNow = fake.recorder.stop;
    fake.recorder.stop = async () => {
      await closing.promise;
      return stopNow();
    };
    await record();
    await env.show(env.docs);
    await record();
    expect(fake.recorder.log).toEqual(['start']);
    await act(async () => closing.resolve());
    await pump();
    expect(fake.recorder.log).toEqual(['start', 'stop', 'start']);
    expect(screen.getByText('Listening…')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await heard('for the form', 0);
    expect(fake.recorder.capturing).toBe(true);
    expect(draft(FORM)).toBe('for the form');
  });

  it('cancelling the one that waits deletes its recording at once and leaves the other alone', async () => {
    const env = await shell();
    await transcribe();
    await env.show(env.docs);
    await transcribe();
    expect(fake.recorder.files.size).toBe(2);
    await press('Cancel dictation');
    expect([...fake.recorder.files]).toEqual([fake.speech.jobs[0]!.uri]);
    expect(fake.speech.jobs[0]!.stops).toBe(0);
    await heard('for the form', 0);
    expect(draft(FORM)).toBe('for the form');
    expect(composer().props.value).toBe('');
    expect(fake.speech.jobs).toHaveLength(1);
    nothingLeft();
  });
});

describe('closing its tab', () => {
  it.each([
    ['while it transcribes', transcribe],
    ['while it records', record],
  ])('%s: its draft outlives the tab, so the text is there when the session is opened again', async (_when, dictate) => {
    const env = await shell();
    await type('Look at');
    await dictate();
    await act(async () => env.tabs.close(env.form));
    await pump();
    expect(fake.recorder.capturing).toBe(false);
    await heard('the form');
    expect(draft(FORM)).toBe('Look at the form');
    nothingLeft();
    await act(async () => env.tabs.open({ machineId: env.box, sessionId: 'form', title: 'Fix the form' }));
    await pump();
    expect(composer().props.value).toBe('Look at the form');
  });
});

describe('leaving the app after going to another chat', () => {
  it('writes nothing while away, and the whole text once on return', async () => {
    const env = await shell();
    await transcribe();
    await env.show(env.docs);
    await appGoes('background');
    expect(fake.speech.jobs[0]!.stops).toBe(1);
    await act(async () => fake.speech.aborted());
    await pump();
    expect(draft(FORM)).toBe('');
    expect(fake.recorder.files.size).toBe(1);
    await appGoes('active');
    expect(fake.speech.jobs).toHaveLength(2);
    await heard('the whole form');
    expect(draft(FORM)).toBe('the whole form');
    expect(composer().props.value).toBe('');
    await env.show(env.form);
    expect(composer().props.value).toBe('the whole form');
    expect(within(screen.getByTestId('shell')).queryByRole('alert')).toBeNull();
    nothingLeft();
  });

  it('with another session waiting its turn: both texts end once in their own drafts', async () => {
    const env = await shell();
    await transcribe();
    await env.show(env.docs);
    await transcribe();
    await env.show(env.otherForm);
    await appGoes('background');
    await act(async () => fake.speech.aborted());
    await pump();
    expect(fake.speech.jobs).toHaveLength(1);
    expect(fake.recorder.files.size).toBe(2);
    await appGoes('active');
    expect(fake.speech.jobs).toHaveLength(2);
    const said = (job: number) => (fake.speech.jobs[job]!.uri === fake.speech.jobs[0]!.uri ? 'for the form' : 'for the docs');
    await heard(said(1), 1);
    expect(fake.speech.jobs).toHaveLength(3);
    await heard(said(2), 2);
    expect(draft(FORM)).toBe('for the form');
    expect(draft(DOCS)).toBe('for the docs');
    expect(draft(OTHER_FORM)).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
    nothingLeft();
  });
});
