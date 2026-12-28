import { act, fireEvent, screen, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { chatKey, NEW_CHAT } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { MemoryStorage } from '../../machines/store';
import type { RelayMessage } from '../../relay/protocol';
import { fakeBack } from '../../shell/testBack';
import { restoreWindow, setWindow } from '../../shell/testWindow';
import { pump } from '../../testing/relayHarness';
import { setAppLocalVoice } from '../../voice/local/app';
import { fakeVoice, type FakeVoice } from '../../voice/local/testing/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';
import { bench, card, home, note, press, s } from '../testBench';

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
  await env.mount();
  const sent = () => env.transport.sent('request').map((m) => m.command as RelayMessage).filter((c) => c.type === 'prompt');
  return { ...env, sent };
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

  it('says why a pick failed', async () => {
    await open();
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValueOnce(new Error('No gallery'));
    await attach(dock, 'Attach images');
    expect(note()).toHaveTextContent('No gallery');
  });
});

describe('attaching from a sheet', () => {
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
