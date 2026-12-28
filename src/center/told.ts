import type { Item } from '../conversation/types';
import type { QuestionDetails, SessionQuestion } from '../relay/protocol';
import { cut } from './text';

type Rec = Record<string, unknown>;

const ASK_TOOLS: ReadonlySet<string> = new Set(['ask_user_question', 'ask_user_choice']);
const LETTERS = 4000;

const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});

export const askCalls = (items: readonly Item[]): Rec[] => items.flatMap((item) => (item.kind === 'tool' && item.status === 'running' && ASK_TOOLS.has(item.name) ? [item.args] : []));

function askedAs(title: string, calls: readonly Rec[]): Rec | null {
  const same = calls
    .flatMap((args) => (Array.isArray(args.questions) ? args.questions.map(rec) : [args]))
    .filter(({ question, header }) => typeof question === 'string' && (title === question || (typeof header === 'string' && title === `${header}: ${question}`)));
  return same.length === 1 ? same[0] : null;
}

function wholeOf(short: string, whole: unknown): string {
  if (!short.endsWith('…') || typeof whole !== 'string') return short;
  const text = whole.trim();
  return text.length >= short.length && text.startsWith(short.slice(0, -1)) ? cut(text, LETTERS) : short;
}

export function withWholeTexts(details: QuestionDetails, question: SessionQuestion, calls: readonly Rec[]): QuestionDetails {
  const asked = askedAs(question.title, calls);
  if (!asked) return details;
  const options = new Map((Array.isArray(asked.options) ? asked.options.map(rec) : []).map(({ label, description }) => [label, description]));
  const about = rec(asked.context);
  const descriptions = new Map([...details.descriptions].map(([label, text]) => [label, wholeOf(text, options.get(label))]));
  const context = details.context.map(([name, text]) => [name, wholeOf(text, about[name])] as const);
  const grew = [...descriptions].some(([label, text]) => text !== details.descriptions.get(label)) || context.some(([, text], index) => text !== details.context[index][1]);
  return grew ? { ...details, descriptions, context } : details;
}
