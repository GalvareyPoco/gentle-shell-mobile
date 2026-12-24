import { getLanguage, t, translate, type Language } from '../../i18n';
import { folderName, normalizeFolder } from '../../shell/sidebar';
import type { Machine } from '../../machines/store';
import type { MachineView } from '../../machines/fleet';
import type { LiveNotice } from '../../../modules/gentle-unifiedpush';
import { statesOf } from '../transitions';
import { linksOf } from './link';

export type LiveState = 'working' | 'needs' | 'done' | 'failed';
export type LiveAction = 'open' | 'approve' | 'deny' | 'answer' | 'reply';

export type AskKind = 'confirm' | 'choice' | 'text';

export interface OpenAsk {
  questionId: string | null;
  kind: AskKind;
}

export const KEEP_MS = 15 * 60 * 1000;
/** Below the 3 h after which the phone drops an ongoing one by itself (LiveModel.kt `ONGOING_TIMEOUT_MS`). */
export const REPOST_MS = 60 * 60 * 1000;
export const ANSWER_TTL_MS = 5 * 60 * 1000;
export const SUMMARY_ROWS = 5;
export const SUMMARY_LINES = 9;
export const SUMMARY_CHARS = 80;
const CARD_LINES = 4;
const CARD_LINE_CHARS = 40;

export interface LiveProgress {
  done: number;
  total: number;
}

export interface LiveEntry {
  key: string;
  machineId: string;
  sessionId: string;
  title: string;
  machineName: string;
  state: LiveState;
  since: number;
  progress: LiveProgress | null;
  question: string | null;
  ask: AskKind | null;
  project?: string;
  projectName?: string;
  awaySince?: number;
}

export type LiveMap = ReadonlyMap<string, LiveEntry>;

export const ongoing = (state: LiveState): boolean => state === 'working' || state === 'needs';

export function askKindOf(method: string): AskKind {
  if (method === 'confirm') return 'confirm';
  if (method === 'select') return 'choice';
  return 'text';
}

export function askOfQuestions(questions: readonly { kind: string; state: string }[]): AskKind | null {
  const open = questions.filter((q) => q.state === 'open');
  if (open.some((q) => q.kind === 'confirm')) return 'confirm';
  return open.length ? askKindOf(open[0].kind) : null;
}

function progressOf(brief: LiveProgress | undefined): LiveProgress | null {
  return brief && brief.total > 0 ? { done: brief.done, total: brief.total } : null;
}

const NO_ASKS: ReadonlyMap<string, OpenAsk> = new Map();

export function projectOf(machineId: string, machineName: string, cwd: string | undefined): { project: string; projectName: string } {
  const folder = cwd ? normalizeFolder(cwd) : '';
  return folder ? { project: `${machineId}:${folder}`, projectName: folderName(folder) } : { project: machineId, projectName: machineName };
}

export const reached = (m: MachineView): boolean => m.state === 'connected' && m.listed === true;

export function stepLive(prev: LiveMap, machines: readonly MachineView[], progress: ReadonlyMap<string, LiveProgress>, now: number, asks: ReadonlyMap<string, OpenAsk> = NO_ASKS): Map<string, LiveEntry> {
  const sessions = statesOf(machines.filter(reached));
  const known = new Set(machines.map((m) => m.machine.id));
  const listed = new Set(machines.filter(reached).map((m) => m.machine.id));
  const next = new Map<string, LiveEntry>();
  for (const [key, seen] of sessions) {
    const was = prev.get(key);
    const open = asks.get(key);
    const named = !!open?.questionId;
    let state: LiveState;
    if (seen.state === 'waiting' || (seen.state === 'working' && named)) state = 'needs';
    else if (seen.state === 'working') state = 'working';
    else if (seen.state === 'error') {
      if (!was) continue;
      state = 'failed';
    } else {
      if (!was) continue;
      state = ongoing(was.state) ? 'done' : was.state;
    }
    const brief = progressOf(progress.get(key));
    const kept = state === 'needs' && was?.state === 'needs' && was.question ? was : null;
    const question = state === 'needs' ? (open?.questionId ?? kept?.question ?? null) : null;
    const ask = state === 'needs' ? (open?.kind ?? kept?.ask ?? null) : null;
    next.set(key, {
      key,
      machineId: seen.machineId,
      sessionId: seen.sessionId,
      title: seen.title,
      machineName: seen.machineName,
      state,
      since: was && was.state === state ? was.since : now,
      progress: ongoing(state) ? brief : (brief ?? was?.progress ?? null),
      question,
      ask,
      ...projectOf(seen.machineId, seen.machineName, seen.cwd),
    });
  }
  for (const [key, was] of prev) {
    if (next.has(key) || !known.has(was.machineId)) continue;
    // Out of reach: as it was. Listed no more: only a finished one stays, until it expires.
    if (!ongoing(was.state)) next.set(key, was);
    else if (!listed.has(was.machineId)) next.set(key, { ...was, awaySince: was.awaySince ?? now });
  }
  for (const [key, entry] of next) if (expired(entry, now)) next.delete(key);
  return next;
}

export function endsAt(entry: Pick<LiveEntry, 'state' | 'since' | 'awaySince'>): number | null {
  const from = ongoing(entry.state) ? entry.awaySince : entry.since;
  return from === undefined ? null : from + KEEP_MS;
}

export function expired(entry: Pick<LiveEntry, 'state' | 'since' | 'awaySince'>, now: number): boolean {
  const end = endsAt(entry);
  return end !== null && now >= end;
}

export function actionsOf(state: LiveState, question: string | null, ask: AskKind | null): LiveAction[] {
  if (state !== 'needs') return ['open'];
  if (question && ask === 'confirm') return ['open', 'approve', 'deny'];
  if (question && ask === 'text') return ['open', 'reply'];
  return ['open', 'answer'];
}

export function chipOf(state: LiveState, language: Language = getLanguage()): string {
  return translate(language, state === 'working' ? 'native.live.chip.working' : state === 'needs' ? 'native.live.chip.needs' : state === 'done' ? 'native.live.chip.done' : 'native.live.chip.failed');
}

export function stateLineOf(state: LiveState): string {
  if (state === 'working') return t('native.live.chip.working');
  if (state === 'needs') return t('settings.notifications.alert_needs_you');
  return state === 'done' ? t('native.notify.finished') : t('native.notify.failed');
}

export function rankOf(state: LiveState): number {
  return state === 'needs' ? 0 : state === 'working' ? 1 : state === 'failed' ? 2 : 3;
}

export function lineOf(entry: Pick<LiveEntry, 'state' | 'title' | 'progress'>): string {
  const { progress } = entry;
  return `${chipOf(entry.state)} · ${entry.title}` + (progress ? ` · ${progress.done}/${progress.total}` : '');
}

export interface LiveCounts {
  needs: number;
  working: number;
  failed: number;
  done: number;
}

export function countsOf(entries: Iterable<Pick<LiveEntry, 'state'>>): LiveCounts {
  const counts: LiveCounts = { needs: 0, working: 0, failed: 0, done: 0 };
  for (const e of entries) counts[e.state] += 1;
  return counts;
}

const count = (language: Language, key: Parameters<typeof translate>[1], n: number) => translate(language, key).replace('{count}', String(n));

export function countsTextOf(counts: LiveCounts, language: Language = getLanguage()): string {
  const parts: string[] = [];
  if (counts.needs > 0) parts.push(counts.needs === 1 ? translate(language, 'native.live.summary.needs_one') : count(language, 'native.live.summary.needs_many', counts.needs));
  if (counts.working > 0) parts.push(count(language, 'native.live.summary.working', counts.working));
  if (counts.failed > 0) parts.push(count(language, 'native.live.summary.failed', counts.failed));
  if (counts.done > 0) parts.push(counts.done === 1 ? translate(language, 'native.live.summary.done_one') : count(language, 'native.live.summary.done_many', counts.done));
  return parts.join(' · ');
}

export function summaryTitleOf(counts: LiveCounts, language: Language = getLanguage()): string {
  const total = counts.needs + counts.working + counts.failed + counts.done;
  const agents = count(language, 'native.live.summary.agents', total);
  const states = countsTextOf(counts, language);
  return states ? `${agents} · ${states}` : agents;
}

export interface LiveProject {
  key: string;
  name: string;
  counts: LiveCounts;
  progress: LiveProgress | null;
  rows: LiveEntry[];
}

export interface LiveCard {
  title: string;
  text: string;
  lines: string[];
  chip: string;
  progress: LiveEntry | null;
}

export interface LiveSummary {
  card: LiveCard;
  title: string;
  active: number;
  needs: number;
  counts: LiveCounts;
  projects: LiveProject[];
  rows: LiveEntry[];
  lines: string[];
  text: string;
  more: number;
  lead: LiveEntry;
  target: LiveEntry | null;
  progress: LiveEntry | null;
}

export function ranked(entries: Iterable<LiveEntry>): LiveEntry[] {
  return [...entries].sort((a, b) => rankOf(a.state) - rankOf(b.state) || b.since - a.since || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const projectKeyOf = (e: LiveEntry): string => e.project || e.machineId;
const projectNameOf = (e: LiveEntry): string => e.projectName || e.machineName;

function planOf(entries: readonly LiveEntry[]): LiveProgress | null {
  let done = 0;
  let total = 0;
  for (const e of entries) {
    if (!ongoing(e.state) || !e.progress) continue;
    done += e.progress.done;
    total += e.progress.total;
  }
  return total > 0 ? { done, total } : null;
}

function shownOf(all: readonly LiveEntry[], groups: readonly LiveEntry[][], budget: number): Set<LiveEntry> {
  if (budget <= 0 || groups.length + all.length <= budget) return new Set(all);
  const room = Math.max(3, budget) - 1;
  const fit = groups.slice(0, Math.max(1, Math.min(groups.length, Math.floor(room / 2))));
  const shown = new Set(fit.map((g) => g[0]));
  const keys = new Set(fit.map((g) => projectKeyOf(g[0])));
  let left = room - 2 * fit.length;
  for (const e of all) {
    if (left <= 0) break;
    if (shown.has(e) || !keys.has(projectKeyOf(e))) continue;
    shown.add(e);
    left -= 1;
  }
  return shown;
}

export function summaryOf(entries: Iterable<LiveEntry>, language: Language = getLanguage()): LiveSummary | null {
  const all = ranked(entries);
  const active = all.filter((e) => ongoing(e.state)).length;
  if (active < 2) return null;
  const counts = countsOf(all);
  const byKey = new Map<string, LiveEntry[]>();
  for (const e of all) {
    const key = projectKeyOf(e);
    const group = byKey.get(key);
    if (group) group.push(e);
    else byKey.set(key, [e]);
  }
  const groups = [...byKey.values()];
  const shown = shownOf(all, groups, SUMMARY_LINES);
  const projects: LiveProject[] = [];
  const lines: string[] = [];
  for (const group of groups) {
    const rows = group.filter((e) => shown.has(e));
    if (!rows.length) continue;
    const project: LiveProject = { key: projectKeyOf(group[0]), name: projectNameOf(group[0]), counts: countsOf(group), progress: planOf(group), rows };
    projects.push(project);
    lines.push(headerOf(project, language), ...rows.map((e) => `• ${lineOf(e)}`));
  }
  const more = all.length - shown.size;
  if (more > 0) lines.push(count(language, 'native.live.summary.more', more));
  const lead = all[0];
  return {
    card: cardOf(all, counts, language),
    title: summaryTitleOf(counts, language),
    active,
    needs: counts.needs,
    counts,
    projects,
    rows: projects.flatMap((p) => p.rows),
    lines,
    text: compactOf(groups, language),
    more,
    lead,
    target: all.find((e) => e.state === 'needs') ?? null,
    progress: all.find((e) => ongoing(e.state) && e.progress) ?? null,
  };
}

function shortened(line: string): string {
  if (line.length <= CARD_LINE_CHARS) return line;
  return `${line.slice(0, CARD_LINE_CHARS - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}

function cardLinesOf(others: readonly LiveEntry[], language: Language): string[] {
  const lines = others.slice(0, CARD_LINES).map((e) => {
    const state = e.state === 'working' ? '' : chipOf(e.state, language);
    return shortened([state, projectNameOf(e), e.title].filter((part) => part !== '').join(' · '));
  });
  const more = others.length - lines.length;
  return more > 0 ? [...lines, count(language, 'native.live.summary.more', more)] : lines;
}

function cardOf(all: readonly LiveEntry[], counts: LiveCounts, language: Language): LiveCard {
  const [lead, ...others] = all;
  const lines = cardLinesOf(others, language);
  const project = projectNameOf(lead);
  const join = (...parts: string[]) => parts.filter((part) => part !== '').join(' · ');
  if (lead.state === 'needs') {
    const several = counts.needs > 1 ? count(language, 'native.live.summary.needs_many', counts.needs) : '';
    const chip = translate(language, 'native.live.chip.needs');
    return { title: lead.title, text: join(project, chip, several), lines, chip, progress: null };
  }
  const { progress } = lead;
  return {
    title: lead.title,
    text: join(count(language, 'native.live.summary.working', counts.working), project, progress ? countsTextOf({ ...counts, working: 0 }, language) : ''),
    lines,
    chip: progress ? `${progress.done}/${progress.total}` : translate(language, 'native.live.chip.working'),
    progress: progress ? lead : null,
  };
}

function compactProjectOf(group: readonly LiveEntry[], language: Language): string {
  const name = projectNameOf(group[0]);
  const needs = group.filter((e) => e.state === 'needs').length;
  const named = (rest: string) => (name ? `${name} ${rest}` : rest);
  if (needs === 0) return named(String(group.length));
  const words = needs === 1 ? translate(language, 'native.live.summary.needs_one') : count(language, 'native.live.summary.needs_many', needs);
  const others = group.length - needs;
  return named(words) + (others > 0 ? ` +${others}` : '');
}

function compactOf(groups: readonly LiveEntry[][], language: Language): string {
  const parts = groups.map((g) => compactProjectOf(g, language));
  for (let k = parts.length; k > 1; k -= 1) {
    const text = parts.slice(0, k).join(' · ') + (k < parts.length ? ` · ${count(language, 'native.live.summary.more', parts.length - k)}` : '');
    if (text.length <= SUMMARY_CHARS) return text;
  }
  return parts[0] + (parts.length > 1 ? ` · ${count(language, 'native.live.summary.more', parts.length - 1)}` : '');
}

function headerOf(project: LiveProject, language: Language): string {
  const plan = project.progress ? ` · ${project.progress.done}/${project.progress.total}` : '';
  return `${project.name} · ${countsTextOf(project.counts, language)}${plan}`;
}

export function noticeOf(entry: LiveEntry, now: number, aliases: string[]): LiveNotice {
  const { progress } = entry;
  const state = stateLineOf(entry.state);
  const text = progress ? t('native.live.body_progress', { state, machine: entry.machineName, done: progress.done, total: progress.total }) : t('native.notify.body', { state, machine: entry.machineName });
  const actions = actionsOf(entry.state, entry.question, entry.ask);
  const end = ongoing(entry.state) ? null : endsAt(entry);
  return {
    key: entry.key,
    machineId: entry.machineId,
    sessionId: entry.sessionId,
    aliases,
    title: entry.title,
    text,
    state: entry.state,
    chip: chipOf(entry.state),
    ongoing: ongoing(entry.state),
    at: now,
    since: entry.since,
    keepMs: end === null ? 0 : Math.max(0, end - now),
    done: progress ? progress.done : -1,
    total: progress ? progress.total : -1,
    question: entry.question ?? '',
    ask: entry.ask ?? '',
    actions,
    links: linksOf(entry, actions),
    line: lineOf(entry),
    project: projectKeyOf(entry),
    projectName: projectNameOf(entry),
    machineName: entry.machineName,
  };
}

export function aliasesOf(machine: Pick<Machine, 'id' | 'host' | 'port' | 'fingerprint'>, pushVia: string | null): string[] {
  const out: string[] = [];
  if (pushVia && machine.id === pushVia) out.push('this');
  out.push(`tailscale://${machine.host.trim().toLowerCase().replace(/\.$/, '')}:${machine.port}`);
  if (machine.fingerprint) out.push(machine.fingerprint);
  return out;
}
