import type { MachineView } from '../../machines/fleet';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { SessionEntry } from '../../relay/protocol';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { changes, notificationOf, statesOf } from '../transitions';

afterEach(() => resetLanguageForTest());

function view(id: string, name: string, sessions: SessionEntry[], state: MachineView['state'] = 'connected'): MachineView {
  return { machine: { id, name, host: `${id}.ts.net`, port: 47471 }, state, sessions, listed: state === 'connected', reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [] };
}

const s = (id: string, state: string, title = `Title ${id}`, cwd?: string): SessionEntry => ({ id, title, state, ...(cwd ? { cwd } : {}) });

const found = (before: MachineView[], after: MachineView[]) => changes(statesOf(before), statesOf(after)).map((c) => [c.seen.machineId, c.seen.sessionId, c.change]);

describe('changes (push.rs `changes`)', () => {
  it.each([
    ['idle', 'waiting', 'needs-you'],
    ['working', 'waiting', 'needs-you'],
    ['error', 'waiting', 'needs-you'],
    ['working', 'error', 'failed'],
    ['idle', 'error', 'failed'],
    ['waiting', 'error', 'failed'],
    ['working', 'idle', 'finished'],
  ])('%s → %s is %s', (was, now, change) => {
    expect(found([view('m1', 'mac', [s('a', was)])], [view('m1', 'mac', [s('a', now)])])).toEqual([['m1', 'a', change]]);
  });

  it.each([
    ['waiting', 'waiting'],
    ['error', 'error'],
    ['idle', 'idle'],
    ['working', 'working'],
    ['idle', 'working'],
    ['waiting', 'working'],
    ['waiting', 'idle'],
    ['error', 'idle'],
    ['error', 'working'],
  ])('%s → %s says nothing', (was, now) => {
    expect(found([view('m1', 'mac', [s('a', was)])], [view('m1', 'mac', [s('a', now)])])).toEqual([]);
  });

  it('says nothing of a session first seen, or of one gone', () => {
    expect(found([view('m1', 'mac', [])], [view('m1', 'mac', [s('a', 'waiting')])])).toEqual([]);
    expect(found([view('m1', 'mac', [s('a', 'working')])], [view('m1', 'mac', [])])).toEqual([]);
  });

  it('says nothing new of a machine out of reach, and a machine back says nothing of what it lists first', () => {
    const working = [view('m1', 'mac', [s('a', 'working')])];
    const away = [view('m1', 'mac', [s('a', 'idle')], 'unreachable')];
    expect(found(working, away)).toEqual([]);
    expect(found(away, [view('m1', 'mac', [s('a', 'waiting')])])).toEqual([]);
  });

  it('keeps machines and sessions apart: the same session id on two machines are two sessions', () => {
    const before = [view('m1', 'mac', [s('a', 'working'), s('b', 'idle')]), view('m2', 'box', [s('a', 'working')])];
    const after = [view('m1', 'mac', [s('a', 'idle'), s('b', 'waiting')]), view('m2', 'box', [s('a', 'error')])];
    expect(found(before, after)).toEqual([
      ['m1', 'a', 'finished'],
      ['m1', 'b', 'needs-you'],
      ['m2', 'a', 'failed'],
    ]);
  });
});

describe('the notification (push.rs `message`)', () => {
  const one = (state: string, title: string, cwd?: string) => {
    const [c] = changes(statesOf([view('m1', 'mac', [s('a', 'working', title, cwd)])]), statesOf([view('m1', 'mac', [s('a', state, title, cwd)])]));
    return notificationOf(c.seen, c.change);
  };

  it('carries the session’s title and “<state> · <machine>”, and its route, nothing else', () => {
    expect(one('waiting', 'Fix the build')).toEqual({ id: 'm1/a', title: 'Fix the build', body: 'Needs you · mac', machineId: 'm1', sessionId: 'a' });
    expect(one('error', 'Fix the build').body).toBe('Stopped with an error · mac');
    expect(one('idle', 'Fix the build').body).toBe('Finished · mac');
  });

  it('names an untitled session by its folder, else “Session”', () => {
    expect(one('waiting', '  ', '/home/me/shop/').title).toBe('shop');
    expect(one('waiting', '', 'C:\\work\\api').title).toBe('api');
    expect(one('waiting', '').title).toBe('Session');
  });

  it('speaks the interface language', () => {
    setLanguageForTest('es');
    expect(one('waiting', 'Arreglar').body).toBe('Te necesita · mac');
    expect(one('error', 'Arreglar').body).toBe('Se detuvo con un error · mac');
    expect(one('idle', 'Arreglar').body).toBe('Terminó · mac');
    expect(one('idle', '').title).toBe('Sesión');
  });
});
