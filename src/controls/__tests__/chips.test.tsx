import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ConversationView } from '../../conversation/ui/ConversationView';
import { contextAdvice, formatTokens } from '../sheets/ContextSheet';
import { UsageSheet } from '../sheets/UsageSheet';
import { TODO_BAND } from '../TodoIsland';
import type { FakeHostOptions } from '../../relay/fakeTransport';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';

afterEach(() => resetLanguageForTest());

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

async function open(options: FakeHostOptions = {}, history: Record<string, unknown>[] = []) {
  const relay = fakeRelay({ sessions: [SESSION], ...options });
  relay.host.conversation('s-1').messages.push(...history);
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  /** The Desktop requests sent, as `{method, params}`. */
  const desktop = () =>
    relay.sent('desktop').map((m) => {
      const { method, params } = JSON.parse(String(m.payload)) as { method: string; params: Record<string, unknown> };
      return { method, params };
    });
  return { ...relay, desktop };
}

const sheet = (title: string) => screen.getByLabelText(`${title} sheet`);

describe('the session controls', () => {
  it('puts model, effort, context and cost inside the composer card, the rest in the status row above it', async () => {
    await open();
    const composer = screen.getByLabelText('Message to the agent');
    expect(composer).toBeTruthy();
    expect(screen.queryByLabelText('Session controls')).toBeNull(); // no separate chip row
    expect(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it')).toBeTruthy();
    expect(screen.getByText('Claude Sonnet 4.5')).toBeTruthy();
    expect(screen.getByTestId('model-dot')).toBeTruthy();
    expect(screen.getByLabelText('Effort: medium. Change it')).toBeTruthy();
    expect(screen.getByText('medium')).toBeTruthy();
    expect(screen.getByLabelText('Context used: 64%. Session stats')).toBeTruthy();
    expect(screen.getByTestId('context-success')).toBeTruthy();
    expect(screen.getByLabelText('Session cost: $3.42')).toBeTruthy();
    const status = screen.getByLabelText('Session status');
    expect(within(status).getByLabelText('Review changes · 2 files')).toBeTruthy();
    expect(within(status).getByText('2')).toBeTruthy();
    // Helpers show active/total; jobs show the running count.
    expect(within(status).getByLabelText('Helpers: 2 active of 3')).toBeTruthy();
    expect(within(status).getByText('2/3')).toBeTruthy();
    expect(within(status).getByLabelText('Background jobs: 1 running of 3')).toBeTruthy();
    expect(within(status).getByLabelText('Profile: balanced. Change it')).toBeTruthy();
    // The composer's controls are not in the status row.
    expect(within(status).queryByLabelText(/^Model:/)).toBeNull();
  });

  it('the action button is Send when idle and Stop while the agent works with nothing typed, with the orbit round it', async () => {
    const relay = await open();
    expect(screen.getByLabelText('Send')).toBeTruthy();
    expect(screen.queryByTestId('action-orbit')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'List the files');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();
    expect(screen.getByLabelText('Stop the agent')).toBeTruthy();
    expect(screen.getByTestId('action-orbit')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'only src');
    expect(screen.getByLabelText('Steer the running agent')).toBeTruthy();
  });

  it('the cost opens Usage: the session cost; the last response’s tokens once one reported them (activity.rs `render_usage_chip` 951-1017)', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Session cost: $3.42'));
    await pump();
    const usage = sheet('Usage');
    expect(within(usage).getByLabelText('Session cost: $3.42')).toBeTruthy();
    expect(within(usage).queryByLabelText(/^Input:/)).toBeNull();
  });

  it('Usage lists Input, Output and Cache read of the last response', async () => {
    await render(<UsageSheet usage={{ input: 1200, output: 340, cacheRead: 52000, cacheWrite: 0, cost: 0.01 }} cost={0} onClose={() => undefined} />);
    expect(screen.getByLabelText('Input: 1.2k')).toBeTruthy();
    expect(screen.getByLabelText('Output: 340')).toBeTruthy();
    expect(screen.getByLabelText('Cache read: 52k')).toBeTruthy();
    expect(screen.queryByLabelText(/^Session cost/)).toBeNull();
  });

  it('Model lists the models by provider, marks the current one, and sends set_model', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it'));
    await pump();
    const models = sheet('Model');
    expect(relay.commands()).toContainEqual({ type: 'get_available_models' });
    // One header per provider, its id; the search field always there.
    expect(within(models).getByText('ANTHROPIC')).toBeTruthy(); // ui.rs `section_label` upper-cases it
    expect(within(models).getByText('OPENAI')).toBeTruthy();
    expect(within(models).getByLabelText('Search models…')).toBeTruthy();
    expect(within(models).getByLabelText('Claude Sonnet 4.5, current')).toBeTruthy();
    await fireEvent.press(within(models).getByLabelText('GPT-5'));
    await pump();
    expect(relay.commands()).toContainEqual({ type: 'set_model', provider: 'openai', modelId: 'gpt-5' });
    expect(screen.queryByLabelText('Model sheet')).toBeNull();
    expect(screen.getByLabelText('Model: GPT-5. Change it')).toBeTruthy();
  });

  it('Effort lists the levels and sends set_thinking_level', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Effort: medium. Change it'));
    await pump();
    const effort = sheet('Effort');
    expect(relay.commands()).toContainEqual({ type: 'get_available_thinking_levels' });
    for (const level of ['off', 'minimal', 'low', 'high']) expect(within(effort).getByLabelText(level)).toBeTruthy();
    expect(within(effort).getByLabelText('medium, current')).toBeTruthy();
    await fireEvent.press(within(effort).getByLabelText('high'));
    await pump();
    expect(relay.commands()).toContainEqual({ type: 'set_thinking_level', level: 'high' });
    expect(screen.getByLabelText('Effort: high. Change it')).toBeTruthy();
  });

  it('Context is the desktop’s ring popover: used tokens, window, usage, the bar, advice, Compact now and auto compaction (composer.rs `render_context_control` 92-345)', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Context used: 64%. Session stats'));
    await pump();
    const context = sheet('Context');
    expect(relay.commands()).toContainEqual({ type: 'get_session_stats' });
    expect(within(context).getByLabelText('Used tokens: 128k')).toBeTruthy();
    expect(within(context).getByLabelText('Context window: 200k')).toBeTruthy();
    expect(within(context).getByLabelText('Usage: 64%')).toBeTruthy();
    expect(within(context).getByTestId('context-progress-success')).toBeTruthy();
    expect(within(context).getByText('Compacting summarizes the conversation to free context.')).toBeTruthy();
    expect(within(context).getByText('Add what to keep with /compact <instructions>.')).toBeTruthy();
    // get_state's autoCompactionEnabled; a tap sends set_auto_compaction.
    const auto = within(context).getByLabelText('Compact automatically when nearly full');
    expect(auto.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(auto);
    await pump();
    expect(relay.commands()).toContainEqual({ type: 'set_auto_compaction', enabled: false });
    expect(within(sheet('Context')).getByLabelText('Compact automatically when nearly full').props.accessibilityState).toMatchObject({ checked: false });
    // Session information unfolds the session's totals.
    expect(within(sheet('Context')).queryByText('Session totals')).toBeNull();
    await fireEvent.press(within(sheet('Context')).getByLabelText('Session information'));
    await pump();
    expect(within(sheet('Context')).getByText('Session totals')).toBeTruthy();
    await fireEvent.press(within(sheet('Context')).getByLabelText('Compact now'));
    await pump();
    expect(relay.commands()).toContainEqual({ type: 'compact' });
    expect(screen.getByLabelText('Context used: 12%. Session stats')).toBeTruthy();
    expect(within(sheet('Context')).getByLabelText('Used tokens: 24k')).toBeTruthy();
  });

  it('Context advice follows the desktop’s thresholds: 70 % high, 90 % full (composer.rs 128-205)', () => {
    expect(contextAdvice(50)).toBe('Compacting summarizes the conversation to free context.');
    expect(contextAdvice(70)).toBe('Consider compacting or starting a new session.');
    expect(contextAdvice(90)).toBe('Context nearly full. Compact or start a new session.');
    expect(formatTokens(999)).toBe('999');
    expect(formatTokens(128000)).toBe('128k');
    expect(formatTokens(1500)).toBe('1.5k');
    expect(formatTokens(2_000_000)).toBe('2M');
    expect(formatTokens(1_250_000)).toBe('1.3M');
  });

  it('Profile lists the profiles of the session’s machine and applies one to this session only, saying what Gentle Shell said', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Profile: balanced. Change it'));
    await pump();
    const profiles = sheet('Profiles');
    expect(relay.desktop()).toContainEqual({ method: 'get_config', params: { store: 'profiles' } });
    expect(within(profiles).getByLabelText('balanced, current')).toBeTruthy();
    expect(within(profiles).getByText('claude-opus-4-1 · high · 1 agent')).toBeTruthy();
    await fireEvent.press(within(profiles).getByLabelText('fast'));
    await pump();
    // apply_profile's params are exactly { profile, mode }.
    expect(relay.desktop()).toContainEqual({ method: 'apply_profile', params: { profile: 'fast', mode: 'session' } });
    // Applied: Gentle Shell's notes, in order, as the status line; the list stays.
    expect(within(sheet('Profiles')).getByText('The orchestrator follows “fast” in this session.')).toBeTruthy();
    expect(within(sheet('Profiles')).getByLabelText('fast, current')).toBeTruthy();
    expect(screen.getByLabelText('Profile: fast. Change it')).toBeTruthy();
  });

  it('Profile shows Gentle Shell’s confirmation exactly and resends with its token only on Apply (actions.rs `apply_answered`, confirm.rs 139-161)', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Profile: balanced. Change it'));
    await pump();
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('deep'));
    await pump();
    const asked = sheet('Profiles');
    expect(within(asked).getByText('Use “deep” in this session?')).toBeTruthy();
    expect(within(asked).getByText('Its orchestrator runs on claude-opus-4-1.')).toBeTruthy();
    expect(within(asked).getByText('Subagents keep their routes.')).toBeTruthy();
    // Cancel sends nothing and goes back to the list.
    await fireEvent.press(within(asked).getByLabelText('Cancel'));
    await pump();
    expect(relay.desktop().filter((r) => r.method === 'apply_profile')).toHaveLength(1);
    expect(within(sheet('Profiles')).getByLabelText('balanced, current')).toBeTruthy();
    // Apply resends the same request with the token.
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('deep'));
    await pump();
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('Apply'));
    await pump();
    expect(relay.desktop()).toContainEqual({ method: 'apply_profile', params: { profile: 'deep', mode: 'session', confirmation: 'tok-deep-2' } });
    expect(within(sheet('Profiles')).getByText('The orchestrator follows “deep” in this session.')).toBeTruthy();
    expect(screen.getByLabelText('Profile: deep. Change it')).toBeTruthy();
  });

  it('Profile asks again when Gentle Shell answers a token with a new confirmation (env.rs `ApplyAnswer::Confirm`)', async () => {
    const relay = await open();
    relay.host.desktop.staleTokens = 1;
    await fireEvent.press(screen.getByLabelText('Profile: balanced. Change it'));
    await pump();
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('deep'));
    await pump();
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('Apply'));
    await pump();
    // The text changed since it was shown: asked again, never answered here.
    expect(within(sheet('Profiles')).getByText('Use “deep” in this session?')).toBeTruthy();
    expect(screen.getByLabelText('Profile: balanced. Change it')).toBeTruthy();
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('Apply'));
    await pump();
    expect(relay.desktop().filter((r) => r.method === 'apply_profile').map((r) => r.params.confirmation)).toEqual([undefined, 'tok-deep-1', 'tok-deep-2']);
    expect(screen.getByLabelText('Profile: deep. Change it')).toBeTruthy();
  });

  it('Profile says why Gentle Shell did not apply it, or that it refused (actions.rs `apply_answered`, `shell_apply`)', async () => {
    const relay = await open();
    relay.host.desktop.notApplied = { profile: 'fast', notes: [] };
    await fireEvent.press(screen.getByLabelText('Profile: balanced. Change it'));
    await pump();
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('fast'));
    await pump();
    expect(within(sheet('Profiles')).getByText('Gentle Shell did not apply "fast".')).toBeTruthy();
    expect(screen.getByLabelText('Profile: balanced. Change it')).toBeTruthy();
    relay.host.desktop.notApplied = null;
    relay.host.desktop.applyFailure = { code: 'profile_apply_busy', message: 'Another apply is running' };
    await fireEvent.press(within(sheet('Profiles')).getByLabelText('fast'));
    await pump();
    expect(within(sheet('Profiles')).getByText('"fast" was not applied: Another apply is running')).toBeTruthy();
    expect(screen.getByLabelText('Profile: balanced. Change it')).toBeTruthy();
  });

  it('Helpers lists each helper as the desktop’s card does and stops an active one (activity.rs `render_helpers_chip` 762-890, agents.rs 1424-1465)', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Helpers: 2 active of 3'));
    await pump();
    const helpers = sheet('Helpers');
    expect(within(helpers).getByText('2 active')).toBeTruthy();
    expect(within(helpers).getByText('3 total')).toBeTruthy();
    // In Spanish (en.json `session.activity.active`, `session.activity.total`): "total" is the same word.
    await act(async () => setLanguageForTest('es'));
    expect(within(helpers).getByText('2 activos')).toBeTruthy();
    expect(within(helpers).getByText('3 total')).toBeTruthy();
    expect(within(helpers).queryByText('2 active')).toBeNull();
    await act(async () => resetLanguageForTest());
    const scout = within(helpers).getByLabelText('scout, running');
    expect(within(scout).getByText('claude-haiku-4-5 · low')).toBeTruthy();
    expect(within(helpers).getByLabelText('reviewer, completed')).toBeTruthy();
    expect(within(helpers).getByLabelText('planner, waiting')).toBeTruthy();
    expect(within(within(helpers).getByLabelText('reviewer, completed')).getByText('gpt-5 · medium')).toBeTruthy();
    // Stop only for an active helper (`is_active`: running, queued, waiting).
    expect(within(helpers).queryByLabelText('Stop reviewer')).toBeNull();
    expect(within(helpers).getByLabelText('Stop planner')).toBeTruthy();
    await fireEvent.press(within(helpers).getByLabelText('Stop scout'));
    await pump();
    expect(relay.desktop()).toContainEqual({ method: 'cancel_subagent', params: { id: 'sa-1' } });
    expect(within(sheet('Helpers')).getByLabelText('scout, cancelled')).toBeTruthy();
    expect(within(sheet('Helpers')).queryByLabelText('Stop scout')).toBeNull();
  });

  it('Background jobs lists them newest first with the desktop’s words, folds a job’s output open and cancels a running one (activity.rs `render_jobs_chip` 497-650, agents.rs `job_row` 743-900)', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Background jobs: 1 running of 3'));
    await pump();
    const jobs = sheet('Background jobs');
    expect(within(jobs).getByText('1/3')).toBeTruthy();
    const rows = within(jobs).getAllByTestId(/^job-row-/).map((r) => r.props.testID);
    expect(rows).toEqual(['job-row-job-1', 'job-row-job-3', 'job-row-job-2']);
    expect(within(within(jobs).getByTestId('job-row-job-1')).getByText('running')).toBeTruthy();
    expect(within(within(jobs).getByTestId('job-row-job-2')).getByText('failed · exit 1')).toBeTruthy();
    expect(within(within(jobs).getByTestId('job-row-job-2')).getByText('2m0s')).toBeTruthy();
    // A job without a label is "job <id>"; it exited 0: done.
    expect(within(within(jobs).getByTestId('job-row-job-3')).getByText('job job-3')).toBeTruthy();
    expect(within(within(jobs).getByTestId('job-row-job-3')).getByText('done')).toBeTruthy();
    await fireEvent.press(within(jobs).getByLabelText('pnpm dev'));
    await pump();
    expect(relay.desktop()).toContainEqual({ method: 'get_job_output', params: { id: 'job-1' } });
    const out = within(sheet('Background jobs')).getByTestId('job-output');
    expect(within(out).getByText('… earlier output not shown')).toBeTruthy();
    expect(within(out).getByText('  ➜  Local:   ready on http://localhost:5173/')).toBeTruthy();
    expect(within(sheet('Background jobs')).queryByLabelText('Cancel this job: pnpm test')).toBeNull();
    await fireEvent.press(within(sheet('Background jobs')).getByLabelText('Cancel this job: pnpm dev'));
    await pump();
    expect(relay.desktop()).toContainEqual({ method: 'cancel_job', params: { id: 'job-1' } });
  });

  it('a job’s output says when it is empty or gone (agents.rs `job_output_well` 860-900)', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Background jobs: 1 running of 3'));
    await pump();
    await fireEvent.press(within(sheet('Background jobs')).getByLabelText('job job-3'));
    await pump();
    expect(within(sheet('Background jobs')).getByText('No output yet.')).toBeTruthy();
    relay.host.desktop.jobs = relay.host.desktop.jobs.filter((j) => j.id !== 'job-2');
    await fireEvent.press(within(sheet('Background jobs')).getByLabelText('pnpm test'));
    await pump();
    expect(within(sheet('Background jobs')).getByText("This job's output is no longer available.")).toBeTruthy();
  });

  it('Changes lists the changed files and shows a file’s unified diff', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Review changes · 2 files'));
    await pump();
    const changes = sheet('Changes');
    expect(within(changes).getByText('form.ts')).toBeTruthy();
    expect(within(changes).getByText('validate.ts')).toBeTruthy();
    await fireEvent.press(within(changes).getByLabelText('src/checkout/form.ts, modified, +12 −3'));
    await pump();
    expect(relay.desktop()).toContainEqual({ method: 'get_change_diff', params: { root: 'repo', path: 'src/checkout/form.ts' } });
    expect(within(sheet('Changes')).getByLabelText('Added: if (!email.includes("@")) return "Enter an email";')).toBeTruthy();
  });

  it('hides a chip whose read the host refuses, without an error', async () => {
    await open({ desktop: { refuse: ['list_jobs'] }, refuseCommands: ['get_session_stats'] });
    expect(screen.queryByLabelText(/^Background jobs/)).toBeNull();
    expect(screen.queryByLabelText(/^Context used/)).toBeNull();
    expect(screen.getByLabelText('Helpers: 2 active of 3')).toBeTruthy();
    expect(screen.queryByText(/unavailable|refused/i)).toBeNull();
  });

  it('a host without the Desktop channel shows only the RPC chips', async () => {
    await open({ desktop: { unsupported: true } });
    expect(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it')).toBeTruthy();
    for (const label of [/^Profile/, /^Helpers/, /^Background jobs/, /^Changes/]) expect(screen.queryByLabelText(label)).toBeNull();
    expect(screen.queryByText(/unknown message type/)).toBeNull();
  });

  it('a model list the session refuses keeps the Model chip; its picker says there are no models yet (model_picker.rs)', async () => {
    await open({ refuseCommands: ['get_available_models'] });
    await fireEvent.press(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it'));
    await pump();
    expect(within(sheet('Model')).getByText('No models yet. Sign in to a provider.')).toBeTruthy();
    expect(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it')).toBeTruthy();
  });

  it('effort levels the session refuses fall back to the default five (state.rs DEFAULT_THINKING_LEVELS)', async () => {
    await open({ refuseCommands: ['get_available_thinking_levels'] });
    await fireEvent.press(screen.getByLabelText('Effort: medium. Change it'));
    await pump();
    const effort = sheet('Effort');
    for (const level of ['off', 'minimal', 'low', 'high']) expect(within(effort).getByLabelText(level)).toBeTruthy();
    expect(screen.getByLabelText('Effort: medium. Change it')).toBeTruthy();
  });
});

describe('the plan', () => {
  const plan = [
    {
      role: 'assistant',
      content: [{ type: 'toolCall', id: 't1', name: 'todo', arguments: { action: 'set' } }],
      stopReason: 'toolUse',
    },
    {
      role: 'toolResult',
      toolCallId: 't1',
      toolName: 'todo',
      content: [{ type: 'text', text: 'ok' }],
      isError: false,
      details: {
        gentleTodo: {
          tasks: [
            { title: 'Read the form', status: 'done' },
            { title: 'Fix the validation', status: 'in_progress', note: 'email first' },
            { title: 'Write the tests', status: 'pending' },
          ],
        },
      },
    },
  ];

  it('floats the task island over the conversation: Todos, done/total; a tap unfolds the tasks', async () => {
    await open({}, plan);
    const island = screen.getByLabelText('Show tasks');
    expect(within(island).getByText('Todos')).toBeTruthy();
    expect(within(island).getByText('1/3')).toBeTruthy();
    expect(screen.queryByLabelText('Tasks')).toBeNull();
    await fireEvent.press(island);
    const list = screen.getByLabelText('Tasks');
    expect(within(list).getByLabelText('Read the form, done')).toBeTruthy();
    expect(within(list).getByLabelText('Fix the validation, in progress')).toBeTruthy();
    expect(within(list).getByText('email first')).toBeTruthy();
    expect(within(list).getByLabelText('Write the tests, pending')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Hide tasks'));
    expect(screen.queryByLabelText('Tasks')).toBeNull();
  });

  // The folded island is a 36 px pill 10 px down (1 px border each side); the phone keeps that band
  // clear at the top of the transcript so no line hides under it while the list sits at its top.
  const insetOf = () => {
    const style = screen.getByTestId('transcript').props.contentContainerStyle;
    return [style].flat(3).reduce((acc: number, s: { paddingBottom?: number } | null | undefined) => (s && typeof s.paddingBottom === 'number' ? s.paddingBottom : acc), 0);
  };

  // The folded element's room is in the layout flow above the conversation, so it "never covers
  // one", at any scroll position.
  it('the folded island sits in a band in the layout flow above the transcript, never over it, at any scroll position', async () => {
    await open({}, plan);
    expect(TODO_BAND).toBe(10 + 36 + 2);
    const band = screen.getByTestId('todo-band');
    expect(StyleSheet.flatten(band.props.style)).toMatchObject({ height: TODO_BAND });
    // The band and the list are siblings in a column: the list's area starts where the band ends.
    const column = band.parent!;
    const kids = column.children.filter((c): c is typeof band => typeof c !== 'string');
    const bandAt = kids.indexOf(band);
    expect(kids.slice(bandAt + 1).some((k) => within(k).queryByTestId('transcript'))).toBe(true);
    expect(StyleSheet.flatten(column.props.style)).toMatchObject({ flexDirection: 'column' });
    expect(insetOf()).toBe(0);
    // The pill is drawn inside the band: 10 down, 36 + 2 high.
    const slot = StyleSheet.flatten(screen.getByTestId('todo-slot').props.style) as { top: number };
    expect(slot.top + 36 + 2).toBeLessThanOrEqual(TODO_BAND);
    // Scrolled anywhere, the list stays below the band (nothing is laid over it but the unfolded card).
    await fireEvent.scroll(screen.getByTestId('transcript'), { nativeEvent: { contentOffset: { x: 0, y: 900 }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 800 } } });
    expect(screen.getByTestId('todo-band')).toBeTruthy();
  });

  it('folds the unfolded list when the conversation under it is tapped (todo_styles.rs `fold_todo_outside`)', async () => {
    await open({}, plan);
    expect(screen.queryByTestId('todo-outside')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show tasks'));
    expect(screen.getByLabelText('Tasks')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('todo-outside'));
    expect(screen.queryByLabelText('Tasks')).toBeNull();
    expect(screen.getByLabelText('Show tasks')).toBeTruthy();
  });

  it('is absent without a todo call', async () => {
    await open();
    expect(screen.queryByLabelText('Show tasks')).toBeNull();
    expect(insetOf()).toBe(0);
    expect(screen.queryByTestId('todo-band')).toBeNull();
  });
});

describe('slash commands', () => {
  it('a slash at the start opens the menu from get_commands, filters as you type and inserts the command', async () => {
    const relay = await open();
    const input = screen.getByLabelText('Message to the agent');
    await fireEvent.changeText(input, '/');
    await pump();
    expect(relay.commands()).toContainEqual({ type: 'get_commands' });
    const menu = screen.getByLabelText('Commands');
    expect(within(menu).getByLabelText('/compact')).toBeTruthy();
    expect(within(menu).getByLabelText('/review')).toBeTruthy();
    expect(within(menu).queryByLabelText('/gentle:desktop')).toBeNull();
    await fireEvent.changeText(input, '/rev');
    expect(within(screen.getByLabelText('Commands')).queryByLabelText('/compact')).toBeNull();
    await fireEvent.press(within(screen.getByLabelText('Commands')).getByLabelText('/review'));
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('/review ');
    expect(screen.queryByLabelText('Commands')).toBeNull();
    // get_commands is asked once.
    await act(async () => fireEvent.changeText(screen.getByLabelText('Message to the agent'), '/'));
    await pump();
    expect(relay.commands().filter((c) => c.type === 'get_commands')).toHaveLength(1);
  });

  it('stays closed for text that does not start with a slash', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'see /compact');
    await pump();
    expect(screen.queryByLabelText('Commands')).toBeNull();
  });
});
