import { assignmentStatus, botFormProblem, dailySummary, daysText, recentFolders, scheduleToSend, textProblem, validTime, startable } from '../model';

describe('new bot readiness (the desktop’s NewBotSheet::ready)', () => {
  const ok = { name: 'Docs', instructions: 'Keep the docs fresh', cwd: '/home/me/docs' };
  it('needs a name and a folder; the machine judges the rest', () => {
    expect(botFormProblem(ok)).toBeNull();
    expect(botFormProblem({ ...ok, instructions: '' })).toBeNull();
    expect(botFormProblem({ ...ok, name: '  ' })).toBe('Give it a name.');
    expect(botFormProblem({ ...ok, cwd: '' })).toBe('Choose its folder.');
  });

  it('offers up to 5 recent folders, sessions’ then bots’, each once', () => {
    expect(recentFolders(['/a', ' /b ', '', '/a'], ['/c', '/b', '/d', '/e', '/f'])).toEqual(['/a', '/b', '/c', '/d', '/e']);
  });
});

describe('assignment text', () => {
  it('is nonblank, at most 8,192 UTF-8 bytes, without NUL', () => {
    expect(textProblem('Update the changelog')).toBeNull();
    expect(textProblem('   ')).toBe('Enter nonblank text of up to 8,192 UTF-8 bytes, without null characters.');
    expect(textProblem('a\0')).toBe('Enter nonblank text of up to 8,192 UTF-8 bytes, without null characters.');
    expect(textProblem('é'.repeat(4097))).toBe('Enter nonblank text of up to 8,192 UTF-8 bytes, without null characters.');
  });
});

describe('assignmentStatus (the desktop’s Doing)', () => {
  const live = { state: 'delivered', sessionId: 'ffffffffffffffff', sessionAvailable: true };
  it.each([
    ['no runs on this connection', live, 'working', false, 'queued', 'open', null],
    ['no run yet', undefined, undefined, true, 'queued', 'open', null],
    ['queued', { state: 'queued', sessionId: null, sessionAvailable: false }, undefined, true, 'queued', 'open', null],
    ['not delivered', { state: 'notDelivered', sessionId: null, sessionAvailable: false, reason: 'the folder is gone' }, undefined, true, 'not delivered', 'error', 'the folder is gone'],
    ['unconfirmed', { ...live, state: 'unconfirmed' }, undefined, true, 'unconfirmed', 'open', null],
    ['its session works', live, 'working', true, 'working', 'working', null],
    ['its session waits', live, 'waiting', true, 'needs you', 'need', null],
    ['its session failed', live, 'error', true, 'stopped', 'error', null],
    ['its session rests', live, 'idle', true, 'idle', 'open', null],
    // Activity comes from the machine's session list only, not the run.
    ['not in the list', { ...live, activity: 'working' }, undefined, true, 'idle', 'open', null],
    ['its session is gone', { ...live, sessionAvailable: false, unavailableReason: 'it was closed' }, undefined, true, 'ended', 'offline', 'it was closed'],
  ])('%s', (_, run, session, online, label, tone, reason) => {
    expect(assignmentStatus(run as never, session as never, online as boolean)).toEqual({ label, tone, reason });
  });
});

describe('daily rule', () => {
  it('checks HH:MM', () => {
    expect(validTime('00:00')).toBe(true);
    expect(validTime('23:59')).toBe(true);
    expect(validTime('24:00')).toBe(false);
    expect(validTime('9:30')).toBe(false);
  });

  it('names days Monday first, with runs of three or more as ranges', () => {
    expect(daysText(undefined)).toBe('every day');
    expect(daysText([0, 1, 2, 3, 4, 5, 6])).toBe('every day');
    expect(daysText([1, 2, 3, 4, 5])).toBe('Mon–Fri');
    expect(daysText([0, 6])).toBe('Sat, Sun');
    expect(daysText([1, 3, 5])).toBe('Mon, Wed, Fri');
  });

  it('summarizes the rule', () => {
    expect(dailySummary(null)).toBe('Scheduled work is off.');
    expect(dailySummary({ workKey: 'daily', text: 'x' })).toBe('Runs once a day at 00:00 UTC and starts by itself.');
    expect(dailySummary({ workKey: 'daily', text: 'x', time: '09:30', days: [1, 2, 3, 4, 5] })).toBe(
      'Runs Mon–Fri at 09:30, machine time, and starts by itself.',
    );
  });
});

describe('daily schedule to send (the desktop’s DailySheet::chosen)', () => {
  it('sends the time and every chosen day', () => {
    expect(scheduleToSend({ clocked: true, from: null, time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] })).toEqual({ time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] });
    expect(scheduleToSend({ clocked: true, from: null, time: '07:30', days: [5, 1] })).toEqual({ time: '07:30', days: [1, 5] });
  });
  it('sends none without the machine’s clock, or for a 00:00 UTC rule left as shown', () => {
    expect(scheduleToSend({ clocked: false, from: null, time: '09:00', days: [1] })).toEqual({});
    expect(scheduleToSend({ clocked: true, from: { workKey: 'daily', text: 'x' }, time: '00:00', days: [0, 1, 2, 3, 4, 5, 6] })).toEqual({});
  });
  it('refuses a bad time or no day', () => {
    expect(scheduleToSend({ clocked: true, from: null, time: '9:00', days: [1] })).toBeNull();
    expect(scheduleToSend({ clocked: true, from: null, time: '09:00', days: [] })).toBeNull();
  });
});

describe('startable (remote/machines.rs `AssignmentRunStatus::startable` 539-545)', () => {
  const run = (state: 'queued' | 'notDelivered' | 'unconfirmed' | 'delivered', sessionId: string | null = null) => ({ state, sessionId, sessionAvailable: false });
  it('a queued run, or one not delivered that never got a session, may start; only while runs are offered', () => {
    expect(startable(run('queued'), true)).toBe(true);
    expect(startable(run('notDelivered'), true)).toBe(true);
    expect(startable(run('notDelivered', '00000000000000ab'), true)).toBe(false);
    expect(startable(run('delivered', '00000000000000ab'), true)).toBe(false);
    expect(startable(run('unconfirmed'), true)).toBe(false);
    expect(startable(undefined, true)).toBe(false);
    expect(startable(run('queued'), false)).toBe(false);
  });
});
