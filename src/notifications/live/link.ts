import { DEEP_LINK_SCHEME } from '../../discovery/links';
import { parseAddress } from '../../machines/address';
import type { MachineView } from '../../machines/fleet';
import type { TapAnswer, TapTarget } from '../notifier';
import type { LiveAction, LiveEntry } from './model';

const ID_LIMIT = 512;
export const TITLE_LIMIT = 200;
export const LINK_LIMIT = 4096;

const e = encodeURIComponent;

export function sessionLink(machineId: string, sessionId: string, title: string, answer?: { kind: 'approve' | 'deny' | 'reply'; question: string }): string {
  const base = `${DEEP_LINK_SCHEME}://live?machine=${e(machineId)}&session=${e(sessionId)}&title=${e(title.slice(0, TITLE_LIMIT))}`;
  return answer ? `${base}&${['answer', answer.kind].join('=')}&${['question', e(answer.question)].join('=')}` : base;
}

export function sessionPushLink(machineId: string, sessionId: string, title: string): string {
  return `${DEEP_LINK_SCHEME}://push?via=${e(machineId)}&machine=this&session=${e(sessionId)}&title=${e(title.slice(0, TITLE_LIMIT))}`;
}

export function linksOf(entry: Pick<LiveEntry, 'machineId' | 'sessionId' | 'title' | 'question'>, actions: readonly LiveAction[]): string[] {
  const { machineId, sessionId, title, question } = entry;
  return actions.map((action) => (question && (action === 'approve' || action === 'deny' || action === 'reply') ? sessionLink(machineId, sessionId, title, { kind: action, question }) : sessionLink(machineId, sessionId, title)));
}

export function query(url: string): Map<string, string> | null {
  const at = url.indexOf('?');
  const out = new Map<string, string>();
  if (at < 0) return out;
  for (const part of url.slice(at + 1).split('#')[0].split('&')) {
    if (part === '') continue;
    const eq = part.indexOf('=');
    const key = eq < 0 ? part : part.slice(0, eq);
    try {
      out.set(key, decodeURIComponent((eq < 0 ? '' : part.slice(eq + 1)).replace(/\+/g, ' ')));
    } catch {
      return null;
    }
  }
  return out;
}

export const fits = (id: string | undefined): id is string => typeof id === 'string' && id !== '' && id.length <= ID_LIMIT;

export function answerOf(params: Map<string, string>): TapAnswer | null {
  const answer = params.get('answer');
  const questionId = params.get('question');
  if ((answer !== 'approve' && answer !== 'deny') || !fits(questionId)) return null;
  return { questionId, confirmed: answer === 'approve' };
}

export function withAnswer(target: TapTarget, params: Map<string, string>): TapTarget {
  const answer = answerOf(params);
  return answer ? { ...target, answer } : target;
}

function paramsOf(url: string, kind: 'live' | 'push'): Map<string, string> | null {
  if (typeof url !== 'string' || url.length > LINK_LIMIT) return null;
  const prefix = `${DEEP_LINK_SCHEME}://${kind}?`;
  if (url.slice(0, prefix.length).toLowerCase() !== prefix) return null;
  return query(url);
}

export function tapOfLiveLink(url: string, machines: readonly MachineView[]): TapTarget | null {
  const params = paramsOf(url, 'live');
  if (!params) return null;
  const machineId = params.get('machine');
  const sessionId = params.get('session');
  if (!fits(machineId) || !fits(sessionId)) return null;
  if (!machines.some((m) => m.machine.id === machineId)) return null;
  return withAnswer({ machineId, sessionId, title: (params.get('title') ?? '').slice(0, TITLE_LIMIT) }, params);
}

export function replyOfLiveLink(url: string): string | null {
  if (typeof url !== 'string' || url.length > LINK_LIMIT) return null;
  const params = query(url);
  const question = params?.get('question');
  return params?.get('answer') === 'reply' && fits(question) ? question : null;
}

export function tapOfPushLink(url: string, machines: readonly MachineView[]): TapTarget | null {
  const params = paramsOf(url, 'push');
  if (!params) return null;
  const via = params.get('via');
  const hub = params.get('machine');
  const sessionId = params.get('session');
  if (!fits(via) || !fits(hub) || !fits(sessionId)) return null;
  let machineId: string | null = null;
  if (hub === 'this') {
    machineId = machines.some((m) => m.machine.id === via) ? via : null;
  } else if (hub.toLowerCase().startsWith('tailscale://')) {
    const address = parseAddress(hub);
    const found = address && machines.find((m) => m.machine.host.toLowerCase().replace(/\.$/, '') === address.host.replace(/\.$/, '') && m.machine.port === address.port);
    machineId = found ? found.machine.id : null;
  }
  if (!machineId) return null;
  return withAnswer({ machineId, sessionId, title: (params.get('title') ?? '').slice(0, TITLE_LIMIT) }, params);
}
