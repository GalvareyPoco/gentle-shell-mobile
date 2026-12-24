import type { DictationEngine, DictationState } from '../dictation';
import { SwitchingDictation } from '../dictationSwitch';
import { FakeSink, flush } from '../local/testing/fakes';
import { fakeVoice } from '../local/testing/voice';

class FakeEngine implements DictationEngine {
  state: DictationState = 'idle';
  readonly log: string[] = [];
  toggle = () => {
    this.log.push('toggle');
    this.state = this.state === 'idle' ? 'listening' : 'idle';
  };
  stop = () => void this.log.push('stop');
  cancel = () => void this.log.push('cancel');
  release = () => void this.log.push('release');
  download = async () => void this.log.push('download');
  clearNotice = () => void this.log.push('clear');
}

async function setup(installed: string[] = [], withSystem = true) {
  const fake = fakeVoice({ installed });
  const system = new FakeEngine();
  const local = new FakeEngine();
  const sink = new FakeSink();
  const dictation = new SwitchingDictation({ system: withSystem ? system : null, local, models: fake.voice.store, sink });
  return { ...fake, system, local, sink, dictation };
}

it('uses the system recognizer until a model is selected, choosing again on each start', async () => {
  const { dictation, system, local, voice } = await setup(['whisper-base']);
  await voice.store.load();
  dictation.toggle();
  expect(system.log).toEqual(['toggle']);
  await voice.store.select('whisper-base');
  dictation.toggle();
  expect(system.log).toEqual(['toggle', 'toggle']);
  expect(local.log).toEqual([]);
  dictation.toggle();
  expect(local.log).toEqual(['toggle']);
  expect(dictation.state).toBe('listening');
  await voice.store.select(null);
  dictation.cancel();
  expect(local.log).toEqual(['toggle', 'cancel']);
});

it('sends a model whose file is gone to the local engine, which says so', async () => {
  const { voice, storage } = await setup(['whisper-base']);
  await voice.store.select('whisper-base');
  const next = fakeVoice({ storage });
  const system = new FakeEngine();
  const local = new FakeEngine();
  const dictation = new SwitchingDictation({ system, local, models: next.voice.store, sink: new FakeSink() });
  await next.voice.store.load();
  dictation.toggle();
  expect(system.log).toEqual([]);
  expect(local.log).toEqual(['toggle']);
});

it('waits for the stored choice, and starts nothing when cancelled meanwhile', async () => {
  const { dictation, system, sink } = await setup();
  dictation.toggle();
  expect(dictation.state).toBe('starting');
  expect(system.log).toEqual([]);
  await flush();
  expect(system.log).toEqual(['toggle']);

  const other = await setup();
  other.dictation.toggle();
  other.dictation.cancel();
  await flush();
  expect(other.system.log).toEqual([]);
  expect(other.dictation.state).toBe('idle');
  expect(other.sink.log).toEqual(['starting', 'drop', 'idle']);
  expect(sink.log).toEqual(['starting']);
});

it('does nothing without any engine', async () => {
  const { dictation, local } = await setup([], false);
  dictation.toggle();
  await flush();
  dictation.toggle();
  expect(local.log).toEqual([]);
  expect(dictation.state).toBe('idle');
});
