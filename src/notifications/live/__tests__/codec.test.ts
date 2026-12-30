import { machineView } from '../../../testing/notifications/push/fakes';
import { linksOf, replyOfLiveLink, sessionLink, sessionPushLink, tapOfLiveLink, tapOfPushLink, TITLE_LIMIT } from '../link';
import { actionsOf } from '../model';

const machines = [machineView('m1', 'box.tail1.ts.net')];
const target = { machineId: 'm1', sessionId: 's/1', title: 'Tú & yo' };

describe('building and reading the same links', () => {
  it('the live link of a session reads back as its tap', () => {
    const url = sessionLink('m1', 's/1', 'Tú & yo');
    expect(url).toBe('gentlemobile://live?machine=m1&session=s%2F1&title=T%C3%BA%20%26%20yo');
    expect(tapOfLiveLink(url, machines)).toEqual(target);
    expect(tapOfPushLink(url, machines)).toBeNull();
  });

  it('the push link of the iOS card reads back as its tap, and only as a push link', () => {
    const url = sessionPushLink('m1', 's/1', 'Tú & yo');
    expect(url).toBe('gentlemobile://push?via=m1&machine=this&session=s%2F1&title=T%C3%BA%20%26%20yo');
    expect(tapOfPushLink(url, machines)).toEqual(target);
    expect(tapOfLiveLink(url, machines)).toBeNull();
  });

  it('one link per action: Approve and Deny carry their answer, a reply its question, Open and Answer none', () => {
    const entry = { machineId: 'm1', sessionId: 's/1', title: 'Tú & yo', question: 'q7' };
    const [open, approve, deny] = linksOf(entry, actionsOf('needs', 'q7', 'confirm'));
    expect(tapOfLiveLink(open, machines)).toEqual(target);
    expect(tapOfLiveLink(approve, machines)).toEqual({ ...target, answer: { questionId: 'q7', confirmed: true } });
    expect(tapOfLiveLink(deny, machines)).toEqual({ ...target, answer: { questionId: 'q7', confirmed: false } });
    const [, reply] = linksOf(entry, actionsOf('needs', 'q7', 'text'));
    expect(replyOfLiveLink(reply)).toBe('q7');
    expect(tapOfLiveLink(reply, machines)).toEqual(target);
    const [, answer] = linksOf({ ...entry, question: null }, actionsOf('needs', null, null));
    expect(answer).toBe(open);
    expect(replyOfLiveLink(answer)).toBeNull();
  });

  it('cuts a long title as the reader does', () => {
    const url = sessionLink('m1', 's1', 'x'.repeat(TITLE_LIMIT + 50));
    expect(tapOfLiveLink(url, machines)?.title).toHaveLength(TITLE_LIMIT);
  });
});
