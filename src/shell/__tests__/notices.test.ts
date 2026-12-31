import type { MachineView } from '../../machines/fleet';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { SessionEntry } from '../../relay/protocol';
import { sessionNotices } from '../notices';

const view = (id: string, name: string, sessions: SessionEntry[], state: MachineView['state'] = 'connected'): MachineView => ({
  machine: { id, name, host: id, port: 47471 },
  state,
  sessions,
  reason: null,
  capabilities: NO_CAPABILITIES,
  via: null,
  unreachable: [],
});

describe('sessionNotices', () => {
  it('lists the sessions that need you, then the failed ones, newest first; offline machines only from before', () => {
    const notices = sessionNotices([
      view('m1', 'Workstation', [
        { id: 'a', title: 'Old question', state: 'waiting', since: 1 },
        { id: 'b', title: 'Broke', state: 'error', error: 'npm test failed\nmore', since: 5 },
        { id: 'c', title: 'Busy', state: 'working', since: 9 },
        { id: 'd', title: 'New question', state: 'waiting', since: 7 },
      ]),
      view('m4', 'Mini', [{ id: 'g', title: 'Turn failed', state: 'idle', failed: '529 overloaded', since: 4 }]),
      view('m2', 'Laptop', [{ id: 'e', title: 'Ended', state: 'error', since: 3 }]),
      view('m3', 'Off', [{ id: 'f', title: 'Was waiting', state: 'waiting', since: 10 }], 'unreachable'),
    ]);
    expect(notices.map((n) => [n.session.id, n.kind, n.detail, n.machineName])).toEqual([
      ['d', 'needs', 'waiting for you', 'Workstation'],
      ['a', 'needs', 'waiting for you', 'Workstation'],
      ['b', 'failed', 'stopped: npm test failed', 'Workstation'],
      ['g', 'failed', 'stopped: 529 overloaded', 'Mini'],
      ['e', 'failed', 'stopped: the agent ended', 'Laptop'],
    ]);
  });
});
