import { FakeClock } from '../../testing/fakeClock';
import { SessionControls } from '../controls';

const GPT = { id: 'gpt-5', name: 'GPT-5', provider: 'openai' };
const OPUS = { id: 'opus', name: 'Opus', provider: 'claude-code' };
const whole = { models: [GPT, OPUS] };

function reading(...answers: (Record<string, unknown> | Error)[]) {
  const clock = new FakeClock();
  let reads = 0;
  const command = async () => {
    const answer = answers[Math.min(reads++, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return { type: 'response', success: true, data: answer };
  };
  const port = { command, commandWrite: command, desktopRequest: command, desktopWrite: command, clock } as unknown as ConstructorParameters<typeof SessionControls>[0];
  const controls = new SessionControls(port);
  return { controls, clock, reads: () => reads };
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const LATE = new Error('it took too long');

describe('a list of models whose reading failed', () => {
  it('is read again by itself when the machine had said it changed, and says why meanwhile', async () => {
    const { controls, clock, reads } = reading({ models: [GPT], loading: true }, LATE, whole);
    await controls.listModels();
    controls.modelsChanged();
    await settle();
    expect(controls.snapshot()).toMatchObject({ modelsLoading: false, modelsError: 'it took too long' });
    clock.advance(5000);
    await settle();
    expect(reads()).toBe(3);
    expect(controls.snapshot().models?.map((m) => m.id)).toEqual(['gpt-5', 'opus']);
    expect(controls.snapshot().modelsError).toBeNull();
  });

  it('gives up after three tries, and stops when nobody looks', async () => {
    const { controls, clock, reads } = reading({ models: [GPT] }, LATE);
    await controls.listModels();
    controls.modelsChanged();
    await settle();
    for (let i = 0; i < 6; i++) {
      clock.advance(60_000);
      await settle();
    }
    expect(reads()).toBe(5);
    controls.modelsChanged();
    controls.stopModels();
    await settle();
    clock.advance(60_000);
    await settle();
    expect(reads()).toBe(6);
  });

  it.each(['modelsChanged', 'reconnected'] as const)('the first time is read again on %s', async (event) => {
    const { controls, reads } = reading(LATE, whole);
    await controls.listModels().catch(() => undefined);
    controls[event]();
    await settle();
    expect(reads()).toBe(2);
    expect(controls.snapshot().models).toHaveLength(2);
  });
});
