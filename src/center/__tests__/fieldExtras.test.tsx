import { act, fireEvent, screen, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { chatKey, NEW_CHAT } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { MemoryStorage } from '../../machines/store';
import type { RelayMessage } from '../../relay/protocol';
import { fakeBack } from '../../testing/shell/testBack';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { pump } from '../../testing/relayHarness';
import { setAppLocalVoice } from '../../voice/local/app';
import { deferred } from '../../testing/voice/local/fakes';
import { fakeVoice, type FakeVoice } from '../../testing/voice/local/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';
import { agent, bench, card, crew, home, note, press, s } from '../../testing/center/testBench';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => {
  class Directory {
    exists = false;
    delete() {}
    create() {}
    list() {
      return [{ uri: 'file:///cache/report.pdf', size: 3 }];
    }
  }
  class File {
    static pickFileAsync = async () => ({ canceled: false, result: [{ uri: 'file:///report.pdf', size: 3, copy: async () => undefined, delete: () => undefined }] });
    async base64() {
      return 'QUJD';
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' }, document: { uri: 'file:///documents' } } };
});

const PNG = { type: 'image', mimeType: 'image/png', data: 'QUJD' };
const FORM = chatKey('box:47471', 'form');
const DOCS = chatKey('box:47471', 'docs');

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let fake: FakeVoice;
beforeEach(async () => {
  back = fakeBack();
  fake = fakeVoice({ installed: ['whisper-base'] });
  await fake.voice.store.select('whisper-base');
  setAppLocalVoice(fake.voice);
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
  for (const key of [FORM, DOCS, NEW_CHAT]) appChats().chat(key).clear();
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///p.png', width: 8, height: 6, mimeType: 'image/png', fileSize: 9 }] } as never);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  for (const job of fake.speech.jobs) job.end.resolve({ result: '', isAborted: true });
  await act(async () => fake.voice.transcriber.shutdown());
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
  back.restore();
  await restoreWindow();
});

async function open() {
  const env = await bench([s('form', 'Fix the form'), s('docs', 'Write the docs', 'working')]);
  stop = env.stop;
  const { store, center } = await env.mount();
  const sent = () => env.transport.sent('request').map((m) => m.command as RelayMessage).filter((c) => c.type === 'prompt');
  return { ...env, store, center, sent };
}

const dock = () => within(within(home()).getByTestId('center-dock', { includeHiddenElements: true }));
const sheet = () => within(screen.getByTestId('center-panel'));
type Where = () => ReturnType<typeof within>;
const text = (where: Where) => where().getByTestId('center-field').props.value;
const tap = (where: Where, name: string) => press(where().getByRole('button', { name }));
const attach = async (where: Where, what: string) => {
  await tap(where, 'Attach');
  await tap(where, what);
};
const writeTo = async (name: RegExp) => {
  await press(within(home()).getByTestId('center-target'));
  await press(within(screen.getByLabelText('Who you are talking to sheet')).getByRole('button', { name }));
};
const heard = async (words: string) => {
  await act(async () => fake.speech.jobs.at(-1)!.end.resolve({ result: words, isAborted: false }));
  await pump();
};
const draft = (key: string) => appChats().chat(key).draft;
const canSend = (where: Where) => !where().getByRole('button', { name: 'Send' }).props.accessibilityState.disabled;

describe('attaching from the field at the bottom', () => {
  it('stays with who it writes to, and goes there with no text at all', async () => {
    const env = await open();
    await writeTo(/^Fix the form/);
    expect(canSend(dock)).toBe(false);
    await attach(dock, 'Attach images');
    expect(dock().getByRole('button', { name: 'Remove image 1' })).toBeTruthy();
    await writeTo(/^Write the docs/);
    expect(dock().queryByRole('button', { name: 'Remove image 1' })).toBeNull();
    expect(canSend(dock)).toBe(false);
    await writeTo(/^Fix the form/);
    await tap(dock, 'Send');
    expect(env.sent()).toEqual([{ type: 'prompt', message: '', images: [PNG] }]);
    expect(dock().queryByRole('button', { name: 'Remove image 1' })).toBeNull();
  });

  it('Back closes its open menu, and only then does what it did before', async () => {
    await open();
    const before = back.count();
    await tap(dock, 'Attach');
    expect(dock().getByRole('button', { name: 'Attach images' })).toBeTruthy();
    expect(back.count()).toBe(before + 1);
    await act(async () => void back.press());
    expect(dock().queryByRole('button', { name: 'Attach images' })).toBeNull();
    expect(back.count()).toBe(before);
  });

  it('goes with the first message of a new session', async () => {
    const env = await open();
    await attach(dock, 'Attach files');
    await fireEvent.changeText(dock().getByTestId('center-field'), 'Read it');
    expect(dock().getByLabelText(/^report\.pdf, /)).toBeTruthy();
    await tap(dock, 'Send');
    await pump();
    expect(env.sent()).toEqual([{ type: 'prompt', message: 'Read it\n\nAttached files:\n- /srv/uploads/fake-1/1/report.pdf' }]);
    expect(draft(NEW_CHAT)).toBeNull();
  });

  it('says why a pick failed with who it was for, though another one was chosen meanwhile', async () => {
    await open();
    await writeTo(/^Fix the form/);
    const gallery = deferred<never>();
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockReturnValueOnce(gallery.promise);
    await attach(dock, 'Attach images');
    await writeTo(/^Write the docs/);
    await act(async () => gallery.reject(new Error('No gallery')));
    await pump();
    expect(note()).toBeNull();
    await writeTo(/^Fix the form/);
    expect(note()).toHaveTextContent('No gallery');
  });

  it('says why a pick failed', async () => {
    await open();
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValueOnce(new Error('No gallery'));
    await attach(dock, 'Attach images');
    expect(note()).toHaveTextContent('No gallery');
  });
});

describe('a message on its way', () => {
  const holdsPrompts = (env: Awaited<ReturnType<typeof open>>) => {
    const conn = env.conn();
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (m) => ((m.command as RelayMessage | undefined)?.type === 'prompt' ? void held.push(m) : handle(m));
    return async () => {
      const [{ id, session }] = held.splice(0);
      await act(async () => conn.deliver({ type: 'response', session, id, record: { type: 'response', command: 'prompt', success: true } }));
      await pump();
    };
  };

  it('takes no attachment nor dictation in its field', async () => {
    const env = await open();
    await writeTo(/^Fix the form/);
    const arrives = holdsPrompts(env);
    await fireEvent.changeText(dock().getByTestId('center-field'), 'Look');
    await tap(dock, 'Send');
    const off = (name: string) => dock().getByRole('button', { name }).props.accessibilityState.disabled;
    expect(dock().getByTestId('center-field').props.editable).toBe(false);
    expect([off('Attach'), off('Voice dictation')]).toEqual([true, true]);
    await arrives();
    expect([off('Attach'), off('Voice dictation')]).toEqual([false, false]);
  });

  it('gets a photo asked for just before it: when its session closed, it says that it was not kept', async () => {
    const env = await open();
    await press(card('Write the docs'));
    const arrives = holdsPrompts(env);
    const gallery = deferred<never>();
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockReturnValueOnce(gallery.promise);
    await fireEvent.changeText(sheet().getByTestId('center-field'), 'Look');
    await attach(sheet, 'Attach images');
    await tap(sheet, 'Send');
    await tap(sheet, 'Close');
    await env.change('docs', null);
    await act(async () => gallery.resolve({ canceled: false, assets: [{ uri: 'file:///p.png', width: 8, height: 6, mimeType: 'image/png', fileSize: 9 }] } as never));
    await pump();
    expect(draft(DOCS)).toMatchObject({ images: [{ data: 'QUJD' }] });
    await arrives();
    expect(draft(DOCS)).toBeNull();
    await act(async () => env.center.talk.say(null));
    expect(note()).toHaveTextContent('The session “Write the docs” closed. Its images and files weren’t kept.');
  });

  it('gets words dictated in its own chat: when that closed, they are offered apart from the field', async () => {
    const env = await open();
    await writeTo(/^Fix the form/);
    const arrives = holdsPrompts(env);
    await fireEvent.changeText(dock().getByTestId('center-field'), 'Look');
    await tap(dock, 'Send');
    await act(async () => void env.store.open({ machineId: env.boxId, sessionId: 'form', title: 'Fix the form' }));
    await pump();
    await press(screen.getByLabelText('Voice dictation'));
    await press(screen.getByLabelText('Stop and transcribe'));
    await act(async () => env.store.activate(null));
    await pump();
    await env.change('form', null);
    await heard('and the button');
    expect(draft(FORM)?.text).toBe('and the button');
    await arrives();
    expect(draft(FORM)).toBeNull();
    expect(text(dock)).toBe('');
    expect(within(screen.getByTestId('draft-offer')).getByText('and the button')).toBeTruthy();
  });
});

describe('attaching from a sheet', () => {
  it('a photo with no text for a subagent goes to its session, naming it', async () => {
    const env = await open();
    await env.change('docs', { subagents: crew(1, 0, agent('1', 'running')) });
    await press(within(home()).getByTestId('center-agent'));
    await attach(sheet, 'Attach images');
    await tap(sheet, 'Send');
    expect(env.sent()).toEqual([{ type: 'prompt', message: 'About your subagent gentle-ai-worker 1 (Task 1): ', images: [PNG] }]);
    expect(sheet().queryByRole('button', { name: 'Remove image 1' })).toBeNull();
  });

  it('is for its session, and an answer takes words only, saying so', async () => {
    const env = await open();
    await act(async () => env.host.conversation('docs').ask({ id: 'q1', method: 'input', title: 'Which name?' }));
    await pump();
    await press(card('Write the docs'));
    await attach(sheet, 'Attach images');
    await fireEvent.changeText(sheet().getByTestId('center-field'), 'Rosa');
    await tap(sheet, 'Answer');
    expect(env.host.conversation('docs').answers).toEqual([]);
    expect(sheet().getByTestId('center-note')).toHaveTextContent(/This message has images or files attached\./);
    expect(draft(DOCS)).toMatchObject({ text: 'Rosa', images: [{ data: 'QUJD' }] });
    expect(draft(NEW_CHAT)).toBeNull();
    await tap(sheet, 'Remove image 1');
    await tap(sheet, 'Answer');
    expect(env.host.conversation('docs').answers.map(({ payload }) => payload)).toEqual([{ value: 'Rosa' }]);
  });
});

describe('images for a model that doesn’t take them', () => {
  const WARNING = 'GPT-5 mini doesn’t take images, so it won’t see the ones you attached.';
  const model = (input?: string[]) => ({ id: 'gpt-5-mini', name: 'GPT-5 mini', provider: 'openai', contextWindow: 400000, ...(input ? { input } : {}) });
  const withModel = async (input?: string[]) => {
    const env = await open();
    env.host.conversation('docs').controls.model = model(input);
    return env;
  };
  const asked = (env: Awaited<ReturnType<typeof open>>) => env.transport.sent('request').map((m) => (m.command as RelayMessage).type);

  it('says so in the session’s sheet while there are images, asks the machine for nothing more, and sends them', async () => {
    const env = await withModel(['text']);
    await press(card('Write the docs'));
    expect(sheet().queryByText(WARNING)).toBeNull();
    await attach(sheet, 'Attach images');
    expect(sheet().getByText(WARNING)).toBeTruthy();
    expect(asked(env)).not.toContain('get_available_models');
    expect(asked(env)).not.toContain('get_state');
    await tap(sheet, 'Remove image 1');
    expect(sheet().queryByText(WARNING)).toBeNull();
    await attach(sheet, 'Attach images');
    await tap(sheet, 'Send');
    expect(env.sent()).toHaveLength(1);
    expect(sheet().queryByText(WARNING)).toBeNull();
  });

  it('says so in a wide window’s field', async () => {
    await setWindow(1300);
    await withModel(['text']);
    await press(card('Write the docs'));
    await attach(() => within(home()), 'Attach images');
    expect(within(home()).getByText(WARNING)).toBeTruthy();
  });

  it.each([
    ['takes them', ['text', 'image']],
    ['doesn’t say', undefined],
  ])('says nothing of one that %s', async (_what, input) => {
    await withModel(input);
    await press(card('Write the docs'));
    await attach(sheet, 'Attach images');
    expect(sheet().queryByText(/take images/)).toBeNull();
  });

  it('says nothing in the field at the bottom, which isn’t told the model of who it writes to', async () => {
    await withModel(['text']);
    await writeTo(/^Write the docs/);
    await attach(dock, 'Attach images');
    expect(dock().queryByText(/take images/)).toBeNull();
  });
});

describe('dictating', () => {
  it('writes in the field at the bottom, which sends nothing until it ends', async () => {
    const env = await open();
    await writeTo(/^Fix the form/);
    await fireEvent.changeText(dock().getByTestId('center-field'), 'Look:');
    await tap(dock, 'Voice dictation');
    expect(canSend(dock)).toBe(false);
    await tap(dock, 'Stop and transcribe');
    await heard('the button');
    expect(text(dock)).toBe('Look: the button');
    await tap(dock, 'Send');
    expect(env.prompts()).toEqual(['Look: the button']);
  });

  it('ends in the draft of who it was for when another one is chosen meanwhile', async () => {
    await open();
    await writeTo(/^Fix the form/);
    await tap(dock, 'Voice dictation');
    await tap(dock, 'Stop and transcribe');
    await writeTo(/^Write the docs/);
    await heard('the button');
    expect(text(dock)).toBe('');
    expect([draft(FORM)?.text, draft(DOCS)]).toEqual(['the button', null]);
    await tap(dock, 'Voice dictation');
    await tap(dock, 'Stop and transcribe');
    await heard('chapter two');
    expect([draft(FORM)?.text, text(dock)]).toEqual(['the button', 'chapter two']);
  });

  it('in the sheet of the session the field at the bottom writes to, goes on in one of them, and ends in it once the sheet closes', async () => {
    await open();
    await writeTo(/^Fix the form/);
    await writeTo(/^Write the docs/);
    await press(card('Write the docs'));
    await tap(sheet, 'Voice dictation');
    expect(sheet().getByRole('button', { name: 'Stop and transcribe' })).toBeTruthy();
    await tap(sheet, 'Close');
    await heard('chapter two');
    expect(text(dock)).toBe('chapter two');
    expect(fake.recorder.capturing).toBe(false);
  });

  it('in the field at the bottom, ends when a card’s sheet opens, and its words wait in that field', async () => {
    await open();
    await writeTo(/^Fix the form/);
    await tap(dock, 'Voice dictation');
    expect(fake.recorder.capturing).toBe(true);
    await press(card('Write the docs'));
    expect(fake.recorder.capturing).toBe(false);
    expect(sheet().getByRole('button', { name: 'Voice dictation' })).toBeTruthy();
    await heard('the button');
    expect([text(sheet), draft(DOCS)]).toEqual(['', null]);
    await tap(sheet, 'Close');
    expect(text(dock)).toBe('the button');
  });

  it('stops when a page of the app covers the Center, and its words wait in the field', async () => {
    await open();
    await writeTo(/^Fix the form/);
    await tap(dock, 'Voice dictation');
    await press(screen.getByLabelText('Search'));
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    expect(fake.recorder.capturing).toBe(false);
    await heard('the button');
    await act(async () => void back.press());
    await pump();
    expect(text(dock)).toBe('the button');
    expect(fake.recorder.capturing).toBe(false);
  });

  it('with no voice model leaves the sheet and opens where to get one', async () => {
    fake = fakeVoice();
    setAppLocalVoice(fake.voice);
    await open();
    await press(card('Write the docs'));
    await tap(sheet, 'Voice dictation');
    expect(screen.queryByTestId('center-panel')).toBeNull();
    expect(screen.getAllByText('Voice models').length).toBeGreaterThan(0);
  });
});

it('a dictation of a wide window’s field that fails under “What they said” is said there on return', async () => {
  await setWindow(1300);
  const env = await open();
  const { store } = env;
  const field = () => within(home());
  await act(async () => env.host.tell('form', { from: { you: true }, to: {}, said: 'message', text: 'Go on' }));
  await pump();
  await press(card('Write the docs'));
  await tap(field, 'Voice dictation');
  await tap(field, 'Stop and transcribe');
  await press(field().getByTestId('center-last'));
  expect(screen.getByTestId('center-said-sheet')).toBeTruthy();
  await act(async () => fake.speech.jobs.at(-1)!.end.reject(new Error('oom')));
  await pump();
  await act(async () => store.open({ machineId: env.boxId, sessionId: 'form', title: 'Fix the form' }));
  await pump();
  expect(screen.queryByText('Dictation stopped unexpectedly.')).toBeNull();
  await act(async () => store.activate(null));
  await pump();
  expect(field().getByText('Dictation stopped unexpectedly.')).toBeTruthy();
});

it('a wide window’s field attaches and dictates too', async () => {
  await setWindow(1300);
  const env = await open();
  const field = () => within(home());
  await attach(field, 'Attach images');
  await tap(field, 'Voice dictation');
  await tap(field, 'Stop and transcribe');
  await heard('Look');
  await tap(field, 'Send');
  await pump();
  expect(env.sent()).toEqual([{ type: 'prompt', message: 'Look', images: [PNG] }]);
});
