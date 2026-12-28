import { checkboxOption } from '../conversation/checkboxOption';
import type { SessionQuestion } from '../relay/protocol';

const OWN_WORDS: readonly string[] = ['Type something.', 'Type your answer'];

export type AnsweredBy = 'confirm' | 'options' | 'words' | 'several' | 'session';

const isMark = (option: string): boolean => checkboxOption(option) !== null;

export function answeredBy(question: SessionQuestion): AnsweredBy {
  if (question.cut) return 'session';
  if (question.method === 'confirm') return 'confirm';
  if (question.method === 'input') return 'words';
  if (question.method !== 'select' || !question.options.length) return 'session';
  return question.options.some(isMark) ? 'several' : 'options';
}

export const isOwnWords = (option: string): boolean => OWN_WORDS.includes(option);

export function ownWords(question: SessionQuestion): string | null {
  const by = answeredBy(question);
  return by === 'options' || by === 'several' ? (question.options.find(isOwnWords) ?? null) : null;
}

export const marksOne = (question: SessionQuestion, value: unknown): boolean => typeof value === 'string' && answeredBy(question) === 'several' && isMark(value);

export const endsOf = (question: SessionQuestion): string[] => (answeredBy(question) === 'several' ? question.options.filter((option) => !isMark(option) && !isOwnWords(option)) : []);

function markedIn(question: SessionQuestion): string[] {
  if (answeredBy(question) !== 'several') return [];
  return question.options.flatMap((option) => {
    const box = checkboxOption(option);
    return box?.[0] ? [box[1]] : [];
  });
}

export function saidBy(question: SessionQuestion, option: string): string {
  return (endsOf(question).length === 1 && markedIn(question).join(', ')) || option;
}

export const saidWith = (question: SessionQuestion, words: string): string => [...markedIn(question), words].join(', ');

export const screenOf = (question: SessionQuestion): string => (question.method === 'select' && (question.cut || answeredBy(question) === 'several') ? JSON.stringify([question.title]) : question.id);

export const takesWords = (question: SessionQuestion): boolean => answeredBy(question) === 'words' || ownWords(question) !== null;
