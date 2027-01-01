import { machineView, NTFY } from '../../../testing/notifications/push/fakes';
import type { PushState } from '../controller';
import { pushReadiness } from '../readiness';

const state = (part: Partial<PushState> = {}): PushState => ({ supported: true, distributors: [NTFY], enabled: false, busy: false, machineId: null, address: null, distributor: null, endpoint: null, error: null, ...part });
const on = (part: Partial<PushState> = {}) => state({ enabled: true, machineId: 'm1', distributor: NTFY.id, endpoint: 'https://ntfy.sh/up', ...part });
const m1 = machineView('m1', 'one.ts.net');
const m2 = machineView('m2', 'two.ts.net');
const listed = machineView('m3', 'three.ts.net', { machine: { id: 'm3', name: 'm3', host: 'three.ts.net', port: 47471, via: 'm1' } });
const away = machineView('m4', 'four.ts.net', { state: 'unreachable' });

it('says there is no distributor before anything else', () => {
  expect(pushReadiness(state({ distributors: [] }), [m1])).toEqual({ kind: 'no-distributor' });
});

it('says the distributor was never opened, with push off or on', () => {
  const stopped = [{ ...NTFY, stopped: true }];
  expect(pushReadiness(state({ distributors: stopped }), [m1])).toEqual({ kind: 'stopped', distributor: 'ntfy', enabled: false });
  expect(pushReadiness(on({ distributors: stopped }), [m1])).toEqual({ kind: 'stopped', distributor: 'ntfy', enabled: true });
});

it('claims nothing about opening when the build cannot tell', () => {
  expect(pushReadiness(state(), [m1])).toEqual({ kind: 'unregistered', distributor: 'ntfy' });
});

it('goes by the chosen distributor', () => {
  const other = { id: 'org.other', label: 'Other', stopped: true };
  expect(pushReadiness(state({ distributors: [other, { ...NTFY, stopped: false }], distributor: NTFY.id }), [m1])).toEqual({ kind: 'unregistered', distributor: 'ntfy' });
});

it('names the connected machines this phone is not registered with, not those its host sends for nor the ones away', () => {
  expect(pushReadiness(on(), [m1, m2, listed, away])).toEqual({ kind: 'machines', machines: ['m2'], host: 'm1' });
  expect(pushReadiness(on(), [m1, listed, away])).toBeNull();
});

it('says nothing about machines when the one it is registered with is unknown', () => {
  expect(pushReadiness(on({ machineId: 'gone' }), [m1])).toBeNull();
});

it('leaves a change in the making and an error to say it themselves', () => {
  expect(pushReadiness(state({ busy: true }), [m1])).toBeNull();
  expect(pushReadiness(state({ error: { kind: 'no-endpoint' } }), [m1])).toBeNull();
});
