import type { MachineView } from '../../../machines/fleet';
import { resetLanguageForTest, setLanguageForTest } from '../../../i18n/store';
import { NO_CAPABILITIES } from '../../../relay/capabilities';
import type { SessionEntry } from '../../../relay/protocol';
import { liveLabels } from '../controller';
import { noticeOf, stepLive, SUMMARY_CHARS, SUMMARY_LINES, summaryOf, type LiveEntry, type LiveState } from '../model';
import fixture from './fixtures/summary.json';

afterEach(() => resetLanguageForTest());

interface FixtureEntry {
  key: string;
  machineId: string;
  sessionId: string;
  title: string;
  machineName: string;
  state: string;
  since: number;
  done: number;
  total: number;
  project: string;
  projectName: string;
}

function entryOf(e: FixtureEntry): LiveEntry {
  return {
    key: e.key,
    machineId: e.machineId,
    sessionId: e.sessionId,
    title: e.title,
    machineName: e.machineName,
    state: e.state as LiveState,
    since: e.since,
    progress: e.total > 0 ? { done: e.done, total: e.total } : null,
    question: null,
    ask: null,
    project: e.project,
    projectName: e.projectName,
  };
}

describe('the combined summary by project (shared fixture)', () => {
  it('the budget is the one the fixture was written for', () => {
    expect(SUMMARY_LINES).toBe(9);
    expect(SUMMARY_CHARS).toBe(80);
  });

  // The summary is a promoted Live Update, whose card shows the title, about two lines of text and
  // the bar.
  it('its compact text fits the card: at most SUMMARY_CHARS, the projects cut counted', () => {
    for (const c of fixture.cases) {
      if (c.expected === null) continue;
      const s = summaryOf((c.entries as FixtureEntry[]).map(entryOf))!;
      expect(s.text.length).toBeLessThanOrEqual(SUMMARY_CHARS);
    }
    const five = fixture.cases.find((c) => c.name.startsWith('five projects'))!;
    expect(summaryOf((five.entries as FixtureEntry[]).map(entryOf))!.text).toMatch(/ · \+2 more$/);
  });

  it('its compact text in Spanish', () => {
    setLanguageForTest('es');
    const four = fixture.cases.find((c) => c.name.startsWith('four agents on two machines'))!;
    expect(summaryOf((four.entries as FixtureEntry[]).map(entryOf))!.text).toBe('gentlemobile 1 te necesita · relay-demo 1 · notes 1 · shop 1');
    const five = fixture.cases.find((c) => c.name.startsWith('five projects'))!;
    expect(summaryOf((five.entries as FixtureEntry[]).map(entryOf))!.text).toBe('gentle-shell-gpui 1 te necesita · gentlemobile 2 · relay-demo 1 · +2 más');
    expect(summaryOf((fixture.cases[1].entries as FixtureEntry[]).map(entryOf))!.text).toBe('p1 1 te necesita +2 · p2 4 · p4 4');
  });

  for (const c of fixture.cases) {
    it(c.name, () => {
      const s = summaryOf((c.entries as FixtureEntry[]).map(entryOf));
      if (c.expected === null) {
        expect(s).toBeNull();
        return;
      }
      expect(s).not.toBeNull();
      expect({
        title: s!.title,
        text: s!.text,
        lines: s!.lines,
        rows: s!.rows.map((r) => r.key),
        more: s!.more,
        progress: s!.progress?.key ?? null,
        target: s!.target?.key ?? null,
        card: { ...s!.card, progress: s!.card.progress?.key ?? null },
      }).toEqual(c.expected);
      // A header names a workspace or a machine, never a machine's id.
      const ids = (c.entries as FixtureEntry[]).map((e) => e.machineId);
      for (const line of [s!.title, s!.text, ...s!.lines]) for (const id of ids) expect(line).not.toContain(id);
    });
  }

  it('the same lines whatever order the entries come in', () => {
    const entries = (fixture.cases[1].entries as FixtureEntry[]).map(entryOf);
    expect(summaryOf([...entries].reverse())!.lines).toEqual(summaryOf(entries)!.lines);
  });

  it('in Spanish too: the title, the headers and what was cut', () => {
    setLanguageForTest('es');
    const s = summaryOf((fixture.cases[1].entries as FixtureEntry[]).map(entryOf))!;
    expect(s.title).toBe('11 agentes · 1 te necesita · 7 trabajando · 1 con error · 2 terminados');
    expect(s.lines[0]).toBe('p1 · 1 te necesita · 2 trabajando');
    expect(s.lines[1]).toBe('• Revisar · Ask');
    expect(s.lines[6]).toBe('p4 · 1 trabajando · 1 con error · 2 terminados');
    expect(s.lines[8]).toBe('+6 más');
    const one = summaryOf([entryOf({ ...fixture.cases[0].entries[3], state: 'done' }), entryOf(fixture.cases[0].entries[0]), entryOf(fixture.cases[0].entries[1])])!;
    expect(one.title).toBe('3 agentes · 1 te necesita · 1 trabajando · 1 terminado');
  });

  it('an entry without a project is its machine`s', () => {
    const base = (fixture.cases[0].entries as FixtureEntry[]).map(entryOf);
    const bare = base.map(({ project: _p, projectName: _n, ...rest }) => rest as LiveEntry);
    const s = summaryOf(bare)!;
    expect(s.lines.filter((l) => !l.startsWith('• '))).toEqual(['mac · 1 needs you · 3 working · 4/11', 'Desktop · 1 done']);
  });
});

function view(id: string, name: string, sessions: SessionEntry[]): MachineView {
  return { machine: { id, name, host: `${id}.tail1.ts.net`, port: 47471 }, state: 'connected', sessions, listed: true, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [] };
}

describe('the project of a live entry', () => {
  it('is the workspace the sidebar names: the machine and the session`s folder, named after the folder', () => {
    const live = stepLive(
      new Map(),
      [
        view('m1', 'mac', [
          { id: 's1', title: 'A', state: 'working', cwd: '/home/me/gentlemobile/' },
          { id: 's2', title: 'B', state: 'waiting', cwd: '/' },
          { id: 's3', title: 'C', state: 'working' },
        ]),
      ],
      new Map(),
      1,
    );
    expect(live.get('m1/s1')).toMatchObject({ project: 'm1:/home/me/gentlemobile', projectName: 'gentlemobile' });
    expect(live.get('m1/s2')).toMatchObject({ project: 'm1:/', projectName: '/' });
    // No folder known: the machine is its project.
    expect(live.get('m1/s3')).toMatchObject({ project: 'm1', projectName: 'mac' });
  });

  it('goes with its notice, for the native side to group by', () => {
    const e = entryOf(fixture.cases[0].entries[0] as FixtureEntry);
    expect(noticeOf(e, 1, [])).toMatchObject({ project: 'm1:/home/me/gentlemobile', projectName: 'gentlemobile' });
  });

  it('goes with its machine`s name, which the native side names a project without a workspace by', () => {
    const bare = { ...entryOf(fixture.cases[3].entries[1] as FixtureEntry), project: undefined, projectName: undefined };
    expect(noticeOf(bare, 1, [])).toMatchObject({ project: 'm-mxshkque-0', projectName: 'studio-laptop', machineName: 'studio-laptop' });
  });

  it('the native side gets the words and the line budget of the summary', () => {
    expect(liveLabels()).toMatchObject({
      summaryAgents: '{count} agents',
      summaryWorking: '{count} working',
      summaryFailed: '{count} failed',
      summaryDoneOne: '1 done',
      summaryDoneMany: '{count} done',
      summaryMore: '+{count} more',
      summaryLines: SUMMARY_LINES,
    });
  });
});
