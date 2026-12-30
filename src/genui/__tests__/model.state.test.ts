import { summarize } from '../model/diagram';
import { machineKind, parseMachine } from '../model/state';
import { stateDetails } from '../../testing/genui/fixtures';

describe('the state machine model', () => {
  const base = parseMachine(stateDetails.spec);

  it('names the initial and an unnamed final state as the desktop does', () => {
    const r = machineKind.apply(base, { op: 'remove_state', state: 'start' });
    if (typeof r === 'string') throw new Error(r);
    expect(summarize(machineKind, base, r).summary).toEqual(['removed the initial state (and its 1 transition)']);
  });

  it('clears the current state with its state', () => {
    const r = machineKind.apply(base, { op: 'remove_state', state: 'closed' });
    if (typeof r === 'string') throw new Error(r);
    expect(r.current).toBeUndefined();
    expect(summarize(machineKind, base, r).changes).toEqual([{ op: 'remove_state', state: 'closed' }]);
  });

  it('relabels a transition with its old and new labels', () => {
    const r = machineKind.apply(base, { op: 'update_transition', transition: 'closed->open', event: 'shove' });
    if (typeof r === 'string') throw new Error(r);
    expect(summarize(machineKind, base, r)).toEqual({
      changes: [{ op: 'update_transition', transition: 'closed->open', event: 'shove' }],
      summary: ['relabeled “Closed” → “Open” from “push” to “shove”'],
    });
  });
});
