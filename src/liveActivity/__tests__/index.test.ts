import type { FleetSnapshot, MachineView } from '../../machines/fleet';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { GentleLiveActivityModule } from '../../../modules/gentle-live-activity';
import { setBrief } from '../../conversation/ui/todoBriefs';
import { setOpenAsk } from '../../notifications/live/asks';
import * as liveActivity from '..';
import { getLiveActivities, reportLiveTasks, startLiveActivities, stopLiveActivities } from '..';

function fakeNative(supported = true) {
  const native = {
    isSupported: jest.fn(() => supported),
    start: jest.fn(async () => 'act-1'),
    update: jest.fn(async () => undefined),
    end: jest.fn(async () => undefined),
    list: jest.fn(async () => []),
    endStale: jest.fn(async () => 0),
  } satisfies GentleLiveActivityModule;
  return native;
}

const machine: MachineView = {
  machine: { id: 'm1', name: 'mac', host: 'm1.ts.net', port: 47471 },
  state: 'connected',
  sessions: [{ id: 'a', title: 'Fix login', state: 'waiting' }],
  listed: true,
  reason: null,
  capabilities: NO_CAPABILITIES,
  via: null,
  unreachable: [],
};
const fleet = { snapshot: (): FleetSnapshot => ({ machines: [machine] }), subscribe: () => () => undefined };

afterEach(() => {
  stopLiveActivities();
  setBrief('m1/a', null);
  setOpenAsk('m1/a', null);
});

it('has no ask report of its own: the open questions are the live module’s', () => {
  expect(liveActivity).not.toHaveProperty('reportLiveAsk');
  expect(liveActivity).not.toHaveProperty('askOf');
});

describe('startLiveActivities', () => {
  it('on Android, neither loads nor calls the native module', () => {
    const native = fakeNative();
    const load = jest.fn(() => native);
    expect(startLiveActivities({ fleet, platform: 'android', native: load })).toBeNull();
    reportLiveTasks('m1/a', { done: 1, total: 2 });
    setOpenAsk('m1/a', { questionId: 'q1', kind: 'confirm' });
    expect(load).not.toHaveBeenCalled();
    for (const fn of Object.values(native)) expect(fn).not.toHaveBeenCalled();
  });

  it('on iOS without the module or the extension, starts nothing', () => {
    expect(startLiveActivities({ fleet, platform: 'ios', native: () => null })).toBeNull();
    const native = fakeNative(false);
    expect(startLiveActivities({ fleet, platform: 'ios', native: () => native })).toBeNull();
    expect(native.list).not.toHaveBeenCalled();
    expect(native.start).not.toHaveBeenCalled();
    expect(getLiveActivities()).toBeNull();
  });

  it('on iOS with the extension, follows the fleet, the open questions and the plans', async () => {
    const native = fakeNative();
    const driver = startLiveActivities({ fleet, platform: 'ios', native: () => native });
    expect(driver).not.toBeNull();
    expect(getLiveActivities()).toBe(driver);
    await driver!.settled();
    expect(native.endStale).toHaveBeenCalledWith([]);
    expect(native.start).toHaveBeenCalledWith(expect.objectContaining({ key: 'm1/a', machine: 'mac' }), expect.objectContaining({ state: 'needsInput' }), expect.any(Number));
    setOpenAsk('m1/a', { questionId: 'q1', kind: 'confirm' });
    reportLiveTasks('m1/a', { done: 1, total: 3 });
    await driver!.settled();
    expect(native.update).toHaveBeenLastCalledWith('act-1', expect.objectContaining({ state: 'needsApproval', done: 1, total: 3 }), expect.any(Number));
    stopLiveActivities();
    expect(getLiveActivities()).toBeNull();
    // Stopped: a question shown later reaches no card.
    const calls = native.update.mock.calls.length;
    setOpenAsk('m1/a', { questionId: 'q2', kind: 'text' });
    await driver!.settled();
    expect(native.update).toHaveBeenCalledTimes(calls);
  });

  it('takes each tab’s plan progress from the tabs’ briefs, and none once stopped', async () => {
    setBrief('m1/a', { done: 1, total: 4, blocked: 1 });
    const native = fakeNative();
    const driver = startLiveActivities({ fleet, platform: 'ios', native: () => native })!;
    await driver.settled();
    // A brief there before the start counts from the first card.
    expect(native.start).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ done: 1, total: 4 }), expect.any(Number));
    setBrief('m1/a', { done: 3, total: 4, blocked: 0 });
    await driver.settled();
    expect(native.update).toHaveBeenLastCalledWith('act-1', expect.objectContaining({ done: 3, total: 4 }), expect.any(Number));
    setBrief('m1/a', null);
    await driver.settled();
    expect(native.update).toHaveBeenLastCalledWith('act-1', expect.objectContaining({ done: 0, total: 0 }), expect.any(Number));
    stopLiveActivities();
    const calls = native.update.mock.calls.length;
    setBrief('m1/a', { done: 2, total: 2, blocked: 0 });
    await driver.settled();
    expect(native.update).toHaveBeenCalledTimes(calls);
  });
});
