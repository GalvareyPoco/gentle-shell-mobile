import { ANSWER_TTL_MS, keepPendingAnswer, takePendingAnswer, takePendingAnswerFor } from '../../answers';

it('is taken once, for its session only', () => {
  keepPendingAnswer('m1', 's1', { questionId: 'q1', confirmed: false }, 0);
  expect(takePendingAnswer('m1', 's2', 1)).toBeNull();
  expect(takePendingAnswer('m2', 's1', 1)).toBeNull();
  expect(takePendingAnswer('m1', 's1', 1)).toEqual({ questionId: 'q1', confirmed: false });
  expect(takePendingAnswer('m1', 's1', 2)).toBeNull();
});

it('a newer tap replaces the one before', () => {
  keepPendingAnswer('m1', 's1', { questionId: 'q1', confirmed: true }, 0);
  keepPendingAnswer('m1', 's1', { questionId: 'q2', confirmed: false }, 1);
  expect(takePendingAnswer('m1', 's1', 2)).toEqual({ questionId: 'q2', confirmed: false });
});

it('goes stale after a short while', () => {
  expect(ANSWER_TTL_MS).toBe(5 * 60 * 1000);
  keepPendingAnswer('m1', 's1', { questionId: 'q1', confirmed: true }, 0);
  expect(takePendingAnswer('m1', 's1', ANSWER_TTL_MS + 1)).toBeNull();
});

it('takes an answer only for its own question, keeping it for a later one', () => {
  keepPendingAnswer('m1', 's1', { questionId: 'q9', confirmed: true }, 1);
  expect(takePendingAnswerFor('m1', 's1', 'q8', 2)).toBeNull();
  expect(takePendingAnswerFor('m1', 's1', 'q9', 3)).toEqual({ questionId: 'q9', confirmed: true });
  expect(takePendingAnswerFor('m1', 's1', 'q9', 4)).toBeNull();
});
