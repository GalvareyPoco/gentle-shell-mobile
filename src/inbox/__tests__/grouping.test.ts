import { sessionStatus } from '../grouping';

// 2023-11-14 22:13:20 UTC; the reader is at UTC-6.
const now = 1_700_000_000_000;
const offset = -6 * 3600;
const tenMinAgo = now - 600_000;
const at = (activity: string | undefined, extra: { error?: string; restored?: boolean; hibernated?: boolean; lastSeen?: number | null } = {}) =>
  sessionStatus({ state: activity, since: tenMinAgo, error: extra.error, restored: extra.restored, hibernated: extra.hibernated }, extra.lastSeen ?? null, now, offset);

describe('sessionStatus (remote_machines.rs session_status)', () => {
  it('says what it does and is never working when unreachable', () => {
    expect(at('working')).toEqual({ short: 'working', detail: 'working since 4:03 p.m.', tone: 'working' });
    expect(at('waiting')).toMatchObject({ short: 'waiting for you', tone: 'waiting' });
    expect(at('error', { error: 'the agent exited with code 1' })).toEqual({ short: 'stopped', detail: 'stopped: the agent exited with code 1 since 4:03 p.m.', tone: 'error' });
    const gone = at('working', { lastSeen: now - 60_000 });
    expect(gone).toMatchObject({ short: 'last seen 4:12 p.m.', tone: 'quiet' });
    expect(gone?.detail.startsWith('was working · last seen 4:12 p.m.')).toBe(true);
    expect(at('idle', { lastSeen: now - 86_400_000 })?.short).toBe('last seen Nov 13 4:13 p.m.');
    expect(at('idle', { restored: true })).toEqual({
      short: 'restored',
      detail: 'restored after a restart since 4:03 p.m.: the conversation is back; what was running then was interrupted',
      tone: 'quiet',
    });
    expect(at(undefined)).toBeNull();
  });

  it('a session asleep says so quietly until it wakes', () => {
    expect(at('idle', { restored: true, hibernated: true })).toEqual({ short: 'asleep', detail: 'asleep since 4:03 p.m.', tone: 'asleep' });
    expect(at('idle', { hibernated: true, lastSeen: now - 60_000 })).toEqual({
      short: 'last seen 4:12 p.m.',
      detail: 'asleep · last seen 4:12 p.m.; the machine is unreachable',
      tone: 'quiet',
    });
  });
});
