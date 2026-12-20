import type { MachineView } from '../../machines/fleet';
import { homeTerminal } from '../home';

const connected = (id: string) => ({ state: 'connected', machine: { id }, capabilities: { terminalSessions: true } }) as unknown as MachineView;

describe('homeTerminal with several machines connected', () => {
  const two = [connected('a'), connected('b')];

  it('tells a phone to swipe the drawer in', () => {
    expect(homeTerminal(two, 'drawer')).toEqual({ why: 'native.home.terminal_pick' });
  });

  it('points to the docked sidebar when it is open', () => {
    expect(homeTerminal(two, 'open')).toEqual({ why: 'native.home.terminal_pick_docked' });
  });

  it('asks to expand the docked icon rail first', () => {
    expect(homeTerminal(two, 'rail')).toEqual({ why: 'native.home.terminal_pick_rail' });
  });

  it('opens the only connected machine whatever the layout', () => {
    expect(homeTerminal([connected('a')], 'open')).toEqual({ machineId: 'a' });
  });
});
