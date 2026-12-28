import { useEffect, useMemo, useRef, useState } from 'react';

import type { RelayClient } from '../relay/client';
import {
  parseQuestionDetails,
  parseSessionDetails,
  parseSubagentDetails,
  parseWholeQuestion,
  type QuestionDetails,
  type RelayMessage,
  type SessionCard,
  type SessionQuestion,
  type SessionSubagent,
  type SessionTask,
  type SubagentDetails,
} from '../relay/protocol';
import { cleanSubagent } from './crew';
import { screenOf } from './question';
import type { CenterSession } from './rules';
import { askKey, type Recipient } from './talk';

const AGAIN_MS = 30_000;

export interface Reach {
  client: RelayClient | undefined;
  near: boolean;
  shown: boolean;
}

interface Asking {
  sessionId: string | undefined;
  subagent?: string;
  subject: string | null;
  want: string | null;
  every?: number;
}

interface Told {
  subject: string;
  want: string;
  response: RelayMessage | null;
  before: RelayMessage | null;
}

function useAsked({ client, near, shown }: Reach, { sessionId, subagent, subject, want, every }: Asking): Told | null {
  const [told, setTold] = useState<Told | null>(null);
  const had = useRef<string | null>(null);
  useEffect(() => {
    if (!near) had.current = null;
    if (!near || !shown || !client || sessionId === undefined || subject === null || want === null) return;
    let left = false;
    const got = (response: RelayMessage | null) => {
      if (left) return;
      had.current = want;
      setTold((was) => {
        const last = was?.subject === subject ? was : null;
        if (!response && last?.want === want && last.response) return last;
        return { subject, want, response, before: last && (last.response ?? last.before) };
      });
    };
    const ask = () => {
      const command = { type: 'get_session_details', ...(subagent === undefined ? {} : { subagent }) };
      client.request(sessionId, command).then(got, () => got(null));
    };
    if (had.current !== want) ask();
    const timer = every === undefined ? undefined : setInterval(ask, every);
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [client, near, shown, sessionId, subagent, subject, want, every]);
  return told && told.subject === subject ? told : null;
}

const tellsCards = ({ client, near }: Reach): boolean => near && client?.hello?.answerListed === true;

export interface PanelDetails {
  card: SessionCard | null;
  whole: SessionQuestion | null;
  reading: boolean;
  question: QuestionDetails | null;
  tasks: readonly SessionTask[];
  subagents: readonly SessionSubagent[];
}

export function useSessionDetails(reach: Reach, chosen: Recipient | null, session: CenterSession | null, reading: SessionQuestion | null): PanelDetails {
  const cards = tellsCards(reach);
  const asks = !!session && !chosen?.subagent && (cards || !!session.question || !!session.todo || !!session.subagents?.more);
  const moves = cards && session ? [session.state === 'finished' ? 'idle' : session.state, session.since, session.asleep] : [];
  const want = asks ? JSON.stringify([session.key, session.question?.id, session.todo?.rev, session.subagents, ...moves]) : null;
  const every = cards && session?.state === 'working' ? AGAIN_MS : undefined;
  const told = useAsked(reach, { sessionId: chosen?.sessionId, subject: chosen?.key ?? null, want, every });
  const response = told?.response ?? null;
  const readingId = reading?.id;
  const ask = chosen && reading ? askKey(chosen.key, screenOf(reading)) : null;
  const [kept, setKept] = useState<{ ask: string; question: QuestionDetails } | null>(null);
  const question = useMemo(() => (response && readingId !== undefined ? parseQuestionDetails(response, readingId) : null), [response, readingId]);
  if (question && ask !== null && kept?.question !== question) setKept({ ask, question });
  const said = question ?? (kept && kept.ask === ask ? kept.question : null);
  const [keptWhole, setKeptWhole] = useState<{ ask: string; question: SessionQuestion } | null>(null);
  const cutId = reading?.cut ? reading.id : undefined;
  const read = useMemo(() => (response && cutId !== undefined ? parseWholeQuestion(response, cutId) : null), [response, cutId]);
  if (read && ask !== null && keptWhole?.question !== read) setKeptWhole({ ask, question: read });
  const last = cutId !== undefined && keptWhole?.ask === ask ? keptWhole.question : null;
  const now = read ?? (last?.id === cutId ? last : null);
  const pending = cards && cutId !== undefined && !now && told?.want !== want;
  const whole = now ?? (pending ? last : null);
  const rest = useMemo(() => {
    const details = response && parseSessionDetails(response);
    return { card: details?.card ?? null, tasks: details?.tasks ?? [], subagents: details?.subagents.map(cleanSubagent) ?? [] };
  }, [response]);
  return useMemo(() => ({ question: said, whole, reading: pending, ...rest }), [said, whole, pending, rest]);
}

export interface SubagentReading {
  state: 'reading' | 'told' | 'unlisted' | 'unreadable';
  about: SubagentDetails | null;
}

function tellsOf(response: RelayMessage | null, id: string): SubagentDetails | null {
  const about = response && parseSubagentDetails(response, id);
  return about === 'unlisted' ? null : about;
}

export function useSubagentDetails(reach: Reach, chosen: Recipient | null, session: CenterSession | null): SubagentReading {
  const id = chosen?.subagent?.id;
  const subject = chosen && id !== undefined ? askKey(chosen.key, id) : null;
  const want = subject !== null && session && !session.asleep ? JSON.stringify([subject, session.subagents]) : null;
  const told = useAsked(reach, { sessionId: chosen?.sessionId, subagent: id, subject, want, every: AGAIN_MS });
  const listed = !!session?.subagents?.shown.some((one) => one.id === id);
  return useMemo(() => {
    if (!told || id === undefined) return { state: 'reading', about: null };
    const about = tellsOf(told.response, id);
    if (about) return { state: 'told', about };
    const gone = !listed && !!told.response && parseSubagentDetails(told.response, id) === 'unlisted';
    return { state: gone ? 'unlisted' : 'unreadable', about: tellsOf(told.before, id) };
  }, [told, id, listed]);
}
