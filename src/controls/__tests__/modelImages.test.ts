import { RelayRequestError } from '../../relay/client';
import type { RelayMessage } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';
import { parseModels, SessionControls, type ControlsPort } from '../controls';

const NEXT = { id: 'gpt-5-mini', name: 'GPT-5 mini', provider: 'openai' };
const port = (over: Partial<ControlsPort>): ControlsPort => ({
  command: async () => ({ type: 'response' }) as RelayMessage,
  commandWrite: async () => ({ type: 'response' }) as RelayMessage,
  desktopRequest: async () => ({}),
  desktopWrite: async () => ({}),
  ...over,
});

it('a model that doesn’t say what it takes is unknown, not one without images', () => {
  const images = (input: unknown) => parseModels({ models: [{ ...NEXT, input }] })[0].images;
  expect([images(['text', 'image']), images(['text']), images(undefined), images([])]).toEqual([true, false, null, null]);
});

describe('the list asked for in the background', () => {
  const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
  const LIST = { type: 'response', data: { models: [{ ...NEXT, input: ['text'] }] } };
  function asking() {
    const clock = new FakeClock();
    const command = jest.fn<Promise<RelayMessage>, []>().mockRejectedValue(new Error('timed out'));
    const controls = new SessionControls(port({ command, clock }));
    const after = async (ms: number) => {
      clock.advance(ms);
      await settled();
      return command.mock.calls.length;
    };
    return { clock, command, controls, after };
  }

  it('is tried again 5, 20 and 60 seconds after each failure, and no more', async () => {
    const { clock, controls, after } = asking();
    controls.loadModels();
    const calls = [await after(0), await after(4999), await after(1), await after(19_999), await after(1), await after(59_999), await after(1), await after(3_600_000)];
    expect(calls).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(clock.pending).toBe(0);
  });

  it('stops once it is read, also by the model sheet', async () => {
    const { clock, command, controls, after } = asking();
    controls.loadModels();
    await after(0);
    command.mockResolvedValue(LIST);
    await controls.listModels();
    expect(controls.state.models).toMatchObject([{ id: 'gpt-5-mini', images: false }]);
    expect(await after(3_600_000)).toBe(2);
    controls.loadModels();
    controls.reconnected();
    expect([await after(0), clock.pending]).toEqual([2, 0]);
  });

  it('images attached again after the last try get one more', async () => {
    const { clock, controls, after } = asking();
    const done = controls.loadModels();
    for (const ms of [0, 5000, 20_000, 60_000]) await after(ms);
    done();
    controls.loadModels();
    expect([await after(0), await after(3_600_000), clock.pending]).toEqual([5, 5, 0]);
  });

  it('without images nothing waits: neither a timer nor what a pending request would set', async () => {
    const { clock, command, controls, after } = asking();
    const done = controls.loadModels();
    await after(0);
    expect(clock.pending).toBe(1);
    done();
    expect(clock.pending).toBe(0);
    let fail!: (error: Error) => void;
    command.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    controls.loadModels()();
    fail(new Error('gone'));
    expect([await after(0), clock.pending]).toEqual([2, 0]);
    controls.reconnected();
    expect(await after(3_600_000)).toBe(2);
  });

  it('a request pending at a reconnection isn’t doubled, by the sheet either, and is tried again when it fails', async () => {
    const { command, controls, after } = asking();
    let fail!: (error: Error) => void;
    command.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    controls.loadModels();
    controls.reconnected();
    const sheet = controls.listModels().catch((error: Error) => error.message);
    expect(await after(60_000)).toBe(1);
    fail(new Error('timed out'));
    expect(await sheet).toBe('timed out');
    expect([await after(0), await after(5000)]).toEqual([1, 2]);
  });

  it('a reconnection asks at once and starts the tries over', async () => {
    const { controls, after } = asking();
    controls.loadModels();
    for (const ms of [0, 5000, 20_000, 60_000]) await after(ms);
    controls.reconnected();
    expect([await after(0), await after(5000), await after(20_000), await after(60_000), await after(3_600_000)]).toEqual([5, 6, 7, 8, 8]);
  });

  it('a session that refuses it is not asked again', async () => {
    const { clock, command, controls, after } = asking();
    command.mockRejectedValue(new RelayRequestError('no', 'host'));
    controls.loadModels();
    await after(0);
    controls.loadModels();
    controls.reconnected();
    expect([await after(3_600_000), clock.pending]).toEqual([1, 0]);
  });
});

it('a profile applied here brings its model at once', async () => {
  const command = jest.fn(async () => ({ type: 'response', data: { model: NEXT } }) as RelayMessage);
  const controls = new SessionControls(port({ command, desktopWrite: async () => ({ status: 'applied', notes: [] }) }));
  await controls.applyProfile('Fast');
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(controls.state.model).toMatchObject({ id: 'gpt-5-mini', name: 'GPT-5 mini' });
});
