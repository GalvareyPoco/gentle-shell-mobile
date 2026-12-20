import { keepPendingAnswer, takePendingAnswer } from '../../notifications/answers';
import { asksNow, setOpenAsk } from '../../notifications/live/asks';
import { hardwareKeyboardSeen, noteHardwareKey } from '../../shell/keys';

describe('between tests', () => {
  it('a test leaves an answer, an open question and a keyboard behind', () => {
    keepPendingAnswer('m1', 's1', { questionId: 'q1', confirmed: true });
    setOpenAsk('m1/s1', { questionId: 'q1', kind: 'confirm' });
    noteHardwareKey();
    expect(asksNow().size).toBe(1);
    expect(hardwareKeyboardSeen()).toBe(true);
  });

  it('the next one starts with none of them', () => {
    expect(takePendingAnswer('m1', 's1')).toBeNull();
    expect(asksNow().size).toBe(0);
    expect(hardwareKeyboardSeen()).toBe(false);
  });
});
