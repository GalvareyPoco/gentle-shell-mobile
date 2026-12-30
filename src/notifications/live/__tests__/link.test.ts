import { tapOfPushLink } from '../../push/route';
import { machineView } from '../../../testing/notifications/push/fakes';
import { tapOfLiveLink } from '../link';

const machines = [machineView('m1', 'box.tail1.ts.net'), machineView('m2', 'lab.tail1.ts.net', { via: 'box' })];

describe('tapOfLiveLink', () => {
  it('opens the session of a machine on this phone', () => {
    expect(tapOfLiveLink('gentlemobile://live?machine=m2&session=s1&title=Fix%20login', machines)).toEqual({ machineId: 'm2', sessionId: 's1', title: 'Fix login' });
  });

  it('carries Approve and Deny with the question they answer', () => {
    expect(tapOfLiveLink('gentlemobile://live?machine=m1&session=s1&title=&answer=approve&question=q7', machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: '', answer: { questionId: 'q7', confirmed: true } });
    expect(tapOfLiveLink('gentlemobile://live?machine=m1&session=s1&answer=deny&question=q7', machines)?.answer).toEqual({ questionId: 'q7', confirmed: false });
  });

  it('drops an answer without its question, or one it does not know, but still opens the session', () => {
    expect(tapOfLiveLink('gentlemobile://live?machine=m1&session=s1&answer=approve', machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: '' });
    expect(tapOfLiveLink('gentlemobile://live?machine=m1&session=s1&answer=always&question=q7', machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: '' });
    expect(tapOfLiveLink(`gentlemobile://live?machine=m1&session=s1&answer=approve&question=${'q'.repeat(600)}`, machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: '' });
  });

  it.each([
    ['a push link', 'gentlemobile://push?via=m1&machine=this&session=s1'],
    ['another scheme', 'other://live?machine=m1&session=s1'],
    ['a machine not on this phone', 'gentlemobile://live?machine=gone&session=s1'],
    ['no session', 'gentlemobile://live?machine=m1'],
  ])('ignores %s', (_name, url) => {
    expect(tapOfLiveLink(url, machines)).toBeNull();
  });
});

describe('tapOfPushLink with an answer', () => {
  it('carries Approve and Deny from a pushed live update', () => {
    expect(tapOfPushLink('gentlemobile://push?via=m1&machine=this&session=s1&title=Fix&answer=deny&question=q2', machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: 'Fix', answer: { questionId: 'q2', confirmed: false } });
  });

  it('without one, is the tap it always was', () => {
    expect(tapOfPushLink('gentlemobile://push?via=m1&machine=this&session=s1&title=Fix', machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: 'Fix' });
  });
});
