import { AppState } from 'react-native';

import { loadRecorder } from '../../../modules/gentle-recorder';
import { loadTinyAsr } from '../../../modules/gentle-tinyasr';
import { MemoryStorage, type KeyValueStorage } from '../../machines/store';
import { Dictations } from '../dictations';
import { SPEECH_MODELS } from '../models/catalog';
import type { Hardware } from '../models/recommend';
import { ModelStore } from '../models/store';
import { ENGINES, loadSpeechContext } from './engines';
import { dictationRecorder, type DictationRecorder } from './recorder';
import { Transcriber, type TranscriberOptions } from './transcriber';

export interface LocalVoice {
  readonly store: Omit<ModelStore, 'remove'>;
  readonly recorder: DictationRecorder;
  readonly transcriber: Transcriber;
  readonly dictations: Dictations;
  hardware(): Hardware;
  freeBytes(): number | null;
  removeModel(id: string): Promise<void>;
}

export interface LocalVoiceParts {
  store: ModelStore;
  recorder: DictationRecorder;
  load: TranscriberOptions['load'];
  hardware(): Hardware;
  freeBytes(): number | null;
}

const UNKNOWN_HARDWARE: Hardware = { totalMemory: null, cores: null, arch: 'other', lowRam: false };

function orElse<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export function createLocalVoice({ store, recorder, load, hardware, freeBytes }: LocalVoiceParts): LocalVoice {
  const transcriber = new Transcriber({ load });
  let { selected } = store.get();
  store.subscribe(() => {
    const next = store.get().selected;
    if (next === selected) return;
    selected = next;
    void transcriber.unload();
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'background') void transcriber.shutdown();
  });
  return {
    store,
    recorder,
    transcriber,
    dictations: new Dictations({ recorder, transcriber, models: store }),
    hardware: () => orElse(hardware, UNKNOWN_HARDWARE),
    freeBytes: () => orElse(freeBytes, null),
    removeModel: (id) => transcriber.evict(id, () => store.remove(id)),
  };
}

function storage(): KeyValueStorage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../../machines/asyncStorage') as typeof import('../../machines/asyncStorage')).appStorage;
  } catch {
    return new MemoryStorage();
  }
}

function build(): LocalVoice | null {
  const module = loadRecorder();
  const catalog = SPEECH_MODELS.filter(({ engine }) => ENGINES[engine].isInBuild());
  if (!module || !catalog.length) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { expoModelFiles } = require('../models/files') as typeof import('../models/files');
  const files = expoModelFiles(module, loadTinyAsr());
  return createLocalVoice({
    store: new ModelStore({ storage: storage(), files, catalog }),
    recorder: dictationRecorder(module, files.remove),
    load: loadSpeechContext,
    hardware: () => module.hardware(),
    freeBytes: files.freeBytes,
  });
}

let app: LocalVoice | null | undefined;

export function appLocalVoice(): LocalVoice | null {
  if (app === undefined) app = build();
  return app;
}

export async function cleanLeftRecordings(): Promise<void> {
  await appLocalVoice()?.recorder.clean();
}

export function setAppLocalVoice(voice: LocalVoice | null | undefined): void {
  app = voice;
}
