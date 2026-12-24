import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert, Linking, StyleSheet } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { MemoryStorage } from '../../machines/store';
import { SettingsPageScreen } from '../../screens/SettingsScreen';
import { setAppLocalVoice } from '../../voice/local/app';
import { fakeVoice, type FakeVoice } from '../../voice/local/testing/voice';
import { SPEECH_MODELS } from '../../voice/models/catalog';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';
import { VoiceSection } from '../VoiceSection';

const TINY = 'whisper-tiny';
const BASE = 'whisper-base';

let fake: FakeVoice;
beforeEach(() => {
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
});
afterEach(() => {
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
  resetLanguageForTest();
  jest.restoreAllMocks();
});

async function mount(options: Parameters<typeof fakeVoice>[0] & { selected?: string; free?: number } = {}) {
  fake = fakeVoice(options);
  if (options.free !== undefined) fake.files.free = options.free;
  if (options.selected) await fake.voice.store.select(options.selected);
  setAppLocalVoice(fake.voice);
  await render(<SettingsPageScreen page="voice-models" demo={false} />);
  await act(async () => fake.voice.store.load());
}

const card = (id: string) => within(screen.getByTestId(`voice-model-${id}`));
const START = 'Download a model to dictate.';
const KEYBOARD = 'To dictate without a download, use your keyboard’s own microphone.';
const press = (label: string) =>
  act(async () => {
    fireEvent.press(screen.getByLabelText(label));
  });
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

describe('Settings › General › Voice models', () => {
  it('shows the hardware, how dictation behaves and the keyboard as an alternative, with no engine to choose', async () => {
    await mount();
    expect(screen.getByLabelText('Memory: 8 GB')).toBeTruthy();
    expect(screen.getByLabelText('Cores: 8')).toBeTruthy();
    expect(screen.getByText(/^The text appears after you stop speaking, not live/)).toBeTruthy();
    expect(screen.getByText(KEYBOARD)).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.queryByText(/recognizer/i)).toBeNull();
    expect(screen.getByText(/downloaded from huggingface\.co, only when you tap Download/)).toBeTruthy();
    expect(fake.files.downloads).toEqual([]);
  });

  it('starts by saying to download a model, only while none is installed', async () => {
    await mount({ installed: [BASE] });
    expect(screen.queryByText(START)).toBeNull();
    await act(async () => void (await fake.voice.removeModel(BASE)));
    expect(screen.getByText(START)).toBeTruthy();
  });

  it('says when the hardware cannot be read', async () => {
    await mount({ hardware: { totalMemory: null, cores: null } });
    expect(screen.getByLabelText('Memory: Unknown')).toBeTruthy();
    expect(screen.getByLabelText('Cores: Unknown')).toBeTruthy();
    expect(card(BASE).getByText('Recommended')).toBeTruthy();
    expect(card(BASE).getByText('The phone’s memory couldn’t be read, so this light model is a safe choice.')).toBeTruthy();
  });

  it('puts the recommended model first, with its reason, then the rest once', async () => {
    await mount();
    const ids = screen.getAllByTestId(/^voice-model-/).map((node) => node.props.testID as string);
    expect(ids[0]).toBe('voice-model-parakeet-tdt-v3');
    expect([...ids].sort()).toEqual(SPEECH_MODELS.map((m) => `voice-model-${m.id}`).sort());
    const parakeet = card('parakeet-tdt-v3');
    expect(parakeet.getByText('Recommended')).toBeTruthy();
    expect(parakeet.getByText('This phone has the memory and processor for the most capable model for your language.')).toBeTruthy();
    expect(parakeet.getByText('Download: 356 MB from huggingface.co')).toBeTruthy();
    expect(parakeet.getByText('Languages: 25 European, including English and Spanish')).toBeTruthy();
    expect(parakeet.getByText('NVIDIA, CC-BY-4.0 license')).toBeTruthy();
    expect(card(TINY).getByText('OpenAI, MIT license')).toBeTruthy();
    expect(screen.getAllByText('Recommended')).toHaveLength(1);
  });

  it('marks what is heavy and what does not fit', async () => {
    await mount({ hardware: { totalMemory: 2 * 1024 ** 3 }, free: 400_000_000 });
    expect(card(TINY).getByText('Recommended')).toBeTruthy();
    expect(card(BASE).getByText('Heavy for this phone')).toBeTruthy();
    expect(card('whisper-large-v3-turbo').getByText('Not enough space')).toBeTruthy();
  });

  it('says when nothing fits', async () => {
    await mount({ free: 1000 });
    expect(screen.getByText('There isn’t enough free space for any model. Free some space to download one.')).toBeTruthy();
    expect(screen.queryByText('Recommended')).toBeNull();
  });

  it('recommends for the dictation language', async () => {
    const settings = new VoiceSettings(new MemoryStorage());
    await settings.setLanguage('ja');
    setAppVoiceSettings(settings);
    await mount();
    expect(card('whisper-small').getByText('It understands your dictation language, which the faster model doesn’t.')).toBeTruthy();
    expect(card('parakeet-tdt-v3').getByText('Not for your dictation language')).toBeTruthy();
  });

  it('downloads on a tap, shows the percentage, then is in use by itself', async () => {
    let now = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    await mount();
    await press('Download Whisper Base, 60 MB from huggingface.co');
    await settle();
    expect(fake.files.downloads.map((d) => d.url)).toEqual([SPEECH_MODELS[1]!.url]);
    now += 1_000;
    await act(async () => fake.files.downloads[0]!.options.onProgress(SPEECH_MODELS[1]!.bytes / 2));
    const progress = card(BASE).getByRole('progressbar');
    expect(progress.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 50 });
    expect(card(BASE).getByText('Downloading: 50%')).toBeTruthy();
    expect(screen.getByLabelText(/^Download Whisper Tiny/).props.accessibilityState).toMatchObject({ disabled: true });
    fake.files.finish();
    await settle();
    expect(fake.voice.store.get().selected).toBe(BASE);
    expect(card(BASE).getByText('In use')).toBeTruthy();
    expect(screen.queryByText(START)).toBeNull();
  });

  it('changes the model in use', async () => {
    await mount({ installed: [TINY, BASE], selected: TINY });
    expect(card(TINY).getByText('In use')).toBeTruthy();
    await press('Use Whisper Base');
    expect(fake.voice.store.get().selected).toBe(BASE);
    expect(card(BASE).getByText('In use')).toBeTruthy();
    expect(screen.getAllByText('In use')).toHaveLength(1);
  });

  it('cancels a download', async () => {
    await mount();
    await press('Download Whisper Base, 60 MB from huggingface.co');
    await settle();
    await press('Cancel the download of Whisper Base');
    await settle();
    expect(fake.files.downloads[0]!.options.signal.aborted).toBe(true);
    expect(screen.getByLabelText(/^Download Whisper Base/)).toBeTruthy();
  });

  it('explains a failure and retries', async () => {
    await mount();
    await press('Download Whisper Base, 60 MB from huggingface.co');
    await settle();
    fake.files.downloads[0]!.end.reject(new Error('offline'));
    await settle();
    expect(card(BASE).getByRole('alert')).toHaveTextContent('The download failed. Check your connection and try again.');
    await press('Retry the download of Whisper Base');
    await settle();
    expect(fake.files.downloads).toHaveLength(2);
    await press('Cancel the download of Whisper Base');
  });

  it('deletes only once confirmed, then uses none', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await mount({ installed: [TINY, BASE], selected: BASE });
    await press('Delete Whisper Base');
    expect(alert).toHaveBeenCalledWith('Delete Whisper Base?', 'This frees 60 MB. To dictate again, choose or download another model.', expect.anything());
    expect(fake.files.disk.size).toBe(2);
    const confirm = alert.mock.calls[0]![2]!.find((b) => b.style === 'destructive')!;
    await act(async () => confirm.onPress?.());
    await settle();
    expect([...fake.files.disk.keys()]).toEqual([expect.stringContaining('tiny')]);
    expect(fake.voice.store.get().selected).toBeNull();
    expect(screen.queryByText('In use')).toBeNull();
  });

  it('says when a model could not be deleted', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await mount({ installed: [BASE] });
    fake.files.removeError = new Error('busy');
    await press('Delete Whisper Base');
    await act(async () => alert.mock.calls[0]![2]!.find((b) => b.style === 'destructive')!.onPress?.());
    await settle();
    expect(screen.getByText('The model couldn’t be deleted. Try again.')).toBeTruthy();
    expect(screen.getByLabelText('Use Whisper Base')).toBeTruthy();
  });

  it('says when the selected model is gone, until one is chosen', async () => {
    const before = fakeVoice({ installed: [BASE] });
    await before.voice.store.select(BASE);
    await mount({ installed: [TINY], storage: before.storage });
    expect(screen.getByText('The model you selected isn’t on this phone any more. Download it again or choose another.')).toBeTruthy();
    expect(screen.queryByText('In use')).toBeNull();
    await press('Use Whisper Tiny');
    expect(screen.queryByText(/isn’t on this phone any more/)).toBeNull();
  });

  it('notices a file that went while the app was open', async () => {
    fake = fakeVoice({ installed: [BASE] });
    await fake.voice.store.select(BASE);
    fake.files.disk.clear();
    setAppLocalVoice(fake.voice);
    await render(<SettingsPageScreen page="voice-models" demo={false} />);
    await settle();
    expect(screen.getByText(/isn’t on this phone any more/)).toBeTruthy();
  });

  it('says when this build cannot run local models, offering none', async () => {
    setAppLocalVoice(null);
    await render(<SettingsPageScreen page="voice-models" demo={false} />);
    expect(screen.getByText('This build of the app can’t run voice models on the phone, so the composer has no mic.')).toBeTruthy();
    expect(screen.getByText(KEYBOARD)).toBeTruthy();
    expect(screen.queryByText(START)).toBeNull();
    expect(screen.queryAllByTestId(/^voice-model-/)).toEqual([]);
    expect(screen.queryByLabelText(/^Download/)).toBeNull();
  });

  it('has touch targets at least 44 high and names that may wrap', async () => {
    await mount({ installed: [TINY], selected: TINY });
    for (const node of screen.getAllByRole('button')) {
      const style = StyleSheet.flatten(node.props.style) as { height?: number; minHeight?: number };
      expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(44);
    }
    expect(screen.getByText('Whisper Large v3 Turbo').props.numberOfLines).toBeUndefined();
  });

  it('is in Spanish', async () => {
    setLanguageForTest('es');
    await mount();
    expect(screen.getByText('Descarga un modelo para dictar.')).toBeTruthy();
    expect(screen.getByText('Para dictar sin descargar nada, usa el micrófono de tu teclado.')).toBeTruthy();
    expect(screen.getByLabelText('Descargar Whisper Base, 60 MB desde huggingface.co')).toBeTruthy();
  });
});

describe('Settings › General › Voice', () => {
  const section = async (onModels = jest.fn()) => {
    await render(<VoiceSection onModels={onModels} />);
    await settle();
    return onModels;
  };

  it('opens the page from a button that names the model in use', async () => {
    fake = fakeVoice({ installed: [BASE] });
    setAppLocalVoice(fake.voice);
    const onModels = await section();
    await press('Voice models, None selected');
    expect(onModels).toHaveBeenCalledTimes(1);
    await act(async () => void (await fake.voice.store.select(BASE)));
    expect(screen.getByLabelText('Voice models, In use: Whisper Base')).toBeTruthy();
    expect(screen.getByText('Dictation in the composer uses a voice model on this phone. The text goes into your message and is never sent by itself.')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText(/recognizer|network/i)).toBeNull();
  });

  it('says when this build cannot dictate', async () => {
    setAppLocalVoice(null);
    await section();
    expect(screen.getByText('This build of the app can’t run voice models on the phone, so the composer has no mic.')).toBeTruthy();
  });
});

it('credits the models in About', async () => {
  await render(<SettingsPageScreen page="about" demo={false} />);
  expect(screen.getByText('Whisper by OpenAI')).toBeTruthy();
  expect(screen.getByText('Parakeet TDT 0.6B v3 by NVIDIA')).toBeTruthy();
  expect(screen.getByText(/CC-BY-4\.0 license\. Converted and quantized/)).toBeTruthy();
});

describe('where a model comes from', () => {
  const model = SPEECH_MODELS.find((m) => m.id === BASE)!;

  it('shows the exact file, its publisher and its fingerprint only when asked, and hides it again', async () => {
    await mount();
    const info = 'Where Whisper Base comes from';
    expect(screen.queryByText(model.sha256)).toBeNull();
    expect(screen.getByLabelText(info).props.accessibilityState).toMatchObject({ expanded: false });
    await press(info);
    expect(screen.getByLabelText(info).props.accessibilityState).toMatchObject({ expanded: true });
    for (const text of ['ggerganov/whisper.cpp', model.file, '5359861c739e955e79d9a303bcbc70fb988958b1', '59,707,625 bytes', model.sha256]) expect(card(BASE).getByText(text)).toBeTruthy();
    expect(card(BASE).getByText(/^Made by OpenAI\. Converted for phones by the maintainers of whisper\.cpp/)).toBeTruthy();
    expect(card(BASE).getByText(/deletes the file if either is different/)).toBeTruthy();
    expect(card(TINY).queryByText(/^Made by/)).toBeNull();
    await press(info);
    expect(screen.queryByText(model.sha256)).toBeNull();
    expect(fake.files.downloads).toEqual([]);
  });

  it('opens that same file’s page and the original model in the browser', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await mount();
    await press('Where Parakeet TDT 0.6B v3 comes from');
    await press('View the file on Hugging Face');
    await press('View the original by NVIDIA');
    expect(open.mock.calls.map(([url]) => url)).toEqual([
      'https://huggingface.co/ggml-org/parakeet-GGUF/blob/35156454d1a39de06863303dd209fd2bed6ee079/ggml-parakeet-tdt-0.6b-v3-q4_0.bin',
      'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3',
    ]);
  });
});
