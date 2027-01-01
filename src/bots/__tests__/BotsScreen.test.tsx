import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { StyleSheet } from 'react-native';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../../testing/shell/testBack';
import { SAMPLE_BOT, toolsFleet } from '../../testing/toolsHost';
import { BotScreen } from '../ui/BotScreen';
import { BotsScreen } from '../ui/BotsScreen';

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function list(flags = {}) {
  const env = await toolsFleet(flags);
  stop = env.stop;
  const opened: string[] = [];
  await render(
    <FleetProvider fleet={env.fleet}>
      <BotsScreen machineId={env.machineId} onOpenBot={(id) => opened.push(id)} />
    </FleetProvider>,
  );
  await pump();
  return { ...env, opened };
}

describe('BotsScreen', () => {
  it('lists the machine’s bots and opens one', async () => {
    const env = await list();
    expect(env.sent('bot_list')).toHaveLength(1);
    expect(screen.getByText('Changelog keeper')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Changelog keeper, /home/me/shop'));
    expect(env.opened).toEqual([SAMPLE_BOT]);
  });

  it('creates a bot with a name, instructions and a folder from the folder picker', async () => {
    const env = await list();
    await fireEvent.press(screen.getByLabelText('New bot'));
    const create = () => screen.getByLabelText('Create bot');
    expect(create().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Docs');
    await fireEvent.changeText(screen.getByLabelText('What is it for?'), 'Keep the docs fresh');
    expect(screen.getByLabelText('Use /home/me/shop')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Choose a folder'));
    await pump();
    await fireEvent.press(screen.getByLabelText('shop, folder, repository'));
    await pump();
    await fireEvent.press(screen.getByLabelText('Open a session in shop'));
    await pump();
    expect(env.sent('open')).toEqual([]);
    expect(screen.getAllByText('/home/me/shop')).toHaveLength(2);
    expect(screen.getByLabelText('Use /home/me/shop').props.accessibilityState).toMatchObject({ checked: true });
    expect(create().props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(create());
    await pump();
    expect(env.sent('bot_create')).toEqual([
      { type: 'bot_create', id: expect.any(String), bot: { name: 'Docs', instructions: 'Keep the docs fresh', cwd: '/home/me/shop' } },
    ]);
    expect(env.opened).toHaveLength(1);
    expect(env.opened[0]).toMatch(/^[0-9a-f]{16}$/);
  });

  it('Back closes the folder picker, then the form, then goes on', async () => {
    const back = fakeBack();
    try {
      const env = await list();
      const pressBack = async () => {
        let taken = false;
        await act(async () => {
          taken = back.press();
        });
        await pump();
        return taken;
      };
      expect(await pressBack()).toBe(false);
      await fireEvent.press(screen.getByLabelText('New bot'));
      await fireEvent.changeText(screen.getByLabelText('Name'), 'Docs');
      await fireEvent.press(screen.getByLabelText('Choose a folder'));
      await pump();
      expect(await pressBack()).toBe(true);
      expect(screen.getByLabelText('Name').props.value).toBe('Docs');
      expect(await pressBack()).toBe(true);
      expect(screen.queryByLabelText('Name')).toBeNull();
      expect(screen.getByLabelText('New bot')).toBeTruthy();
      expect(env.sent('bot_create')).toEqual([]);
      expect(await pressBack()).toBe(false);
    } finally {
      back.restore();
    }
  });

  it('says when private bots are not available', async () => {
    await list({ botDefinitions: false });
    expect(screen.getByText('Private bots aren’t available on this machine.')).toBeTruthy();
  });
});

async function bot(flags = {}, before?: (env: Awaited<ReturnType<typeof toolsFleet>>) => void) {
  const env = await toolsFleet(flags);
  stop = env.stop;
  before?.(env);
  const left: string[] = [];
  const opened: string[] = [];
  await render(
    <FleetProvider fleet={env.fleet}>
      <BotScreen machineId={env.machineId} botId={SAMPLE_BOT} onDeleted={() => left.push('deleted')} onOpenSession={(id) => opened.push(id)} />
    </FleetProvider>,
  );
  await pump();
  return { ...env, left, opened, bots: env.host.tools.bots };
}

const TAG_RELEASE = 'fedcba9876543210';
const start = async () => {
  await fireEvent.press(screen.getByLabelText('Start now: Tag the release'));
  await pump();
};

describe('BotScreen: starting assignments (features/bots/assignments.rs, workspace/sidebars/bots.rs `activate_assignment` 917-944, remote/machines.rs `request_assignment_run` 1203-1244)', () => {
  it('a tap on a queued one’s card starts nothing; only its button does, and it names the work', async () => {
    const env = await bot();
    await fireEvent.press(screen.getByText('Tag the release'));
    await fireEvent.press(screen.getByLabelText('Tag the release, queued'));
    await pump();
    expect(env.sent('bot_assignment_start')).toEqual([]);
    expect(env.opened).toEqual([]);
    expect(screen.getByLabelText('Tag the release, queued')).toBeTruthy();
    expect(screen.getAllByText('Start now')).toHaveLength(1);
    await start();
    expect(env.sent('bot_assignment_start')).toHaveLength(1);
    expect(screen.queryByText('Start now')).toBeNull();
  });

  it('its button starts a queued assignment: "starting" until the server answers its run, then what its session does', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.holdStarts = true));
    await start();
    expect(env.sent('bot_assignment_start')).toEqual([{ type: 'bot_assignment_start', id: expect.any(String), botId: SAMPLE_BOT, assignmentId: TAG_RELEASE }]);
    expect(screen.getByLabelText('Tag the release, starting')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Tag the release, starting'));
    await pump();
    expect(env.sent('bot_assignment_start')).toHaveLength(1);
    await act(async () => env.bots.releaseStarts());
    await pump();
    expect(screen.getByLabelText('Tag the release, idle')).toBeTruthy();
  });

  it('a delivered assignment whose session is there opens it and never starts again', async () => {
    const env = await bot();
    await fireEvent.press(screen.getByLabelText('Write the 1.4 changelog, working'));
    await pump();
    expect(env.sent('bot_assignment_start')).toEqual([]);
    expect(env.opened).toEqual(['00000000000000aa']);
  });

  it('keeps its button’s place after the tap, so a second one reaches nothing else', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.holdStarts = true));
    await start();
    const starting = screen.getByRole('button', { name: 'Starting… Tag the release' });
    expect(starting.props.accessibilityState).toMatchObject({ disabled: true });
    const { height } = StyleSheet.flatten(starting.props.style);
    await act(async () => env.bots.releaseStarts());
    await pump();
    expect(screen.queryByText('Starting…')).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId('start-place').props.style)).toMatchObject({ height });
    expect(env.sent('bot_assignment_start')).toHaveLength(1);
  });

  it('a refused start leaves it unconfirmed, with the server’s reason', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.refuseStart = 'the bot’s folder is gone'));
    await start();
    expect(env.sent('bot_assignment_start')).toHaveLength(1);
    expect(screen.getByLabelText('Tag the release, unconfirmed')).toBeTruthy();
    expect(screen.getByText('the bot’s folder is gone')).toBeTruthy();
  });

  it('a new assignment starts once its run says it may (bots.rs 1100-1133)', async () => {
    const env = await bot();
    await fireEvent.changeText(screen.getByLabelText('New assignment'), 'Update the README');
    await fireEvent.press(screen.getByLabelText('Send assignment'));
    await pump();
    const made = env.bots.assignments.find((a) => a.text === 'Update the README')!;
    expect(env.sent('bot_assignment_start')).toEqual([{ type: 'bot_assignment_start', id: expect.any(String), botId: SAMPLE_BOT, assignmentId: made.id }]);
    expect(screen.getByLabelText('Update the README, idle')).toBeTruthy();
  });

  it('never resends a start: a tap after a refused start sends nothing (machines.rs `request_assignment_run` 1216-1222)', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.refuseStart = 'the bot’s folder is gone'));
    await start();
    expect(screen.queryByText('Start now')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Tag the release, unconfirmed'));
    await pump();
    expect(env.sent('bot_assignment_start')).toHaveLength(1);
    expect(screen.getByLabelText('Tag the release, unconfirmed')).toBeTruthy();
  });

  it('a list read replaces an unconfirmed run (machines.rs 1510-1519); then its button may start it', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.refuseStart = 'busy'));
    await start();
    env.bots.refuseStart = null;
    await fireEvent.changeText(screen.getByLabelText('New assignment'), 'Another');
    await fireEvent.press(screen.getByLabelText('Send assignment'));
    await pump();
    expect(screen.getByLabelText('Tag the release, queued')).toBeTruthy();
    await start();
    expect(env.sent('bot_assignment_start').filter((m) => m.assignmentId === TAG_RELEASE)).toHaveLength(2);
  });

  it('mounting the screen with a queued assignment sends no start and no status', async () => {
    const env = await bot();
    expect(screen.getByLabelText('Tag the release, queued')).toBeTruthy();
    expect(env.sent('bot_assignment_start')).toEqual([]);
    expect(env.sent('bot_assignment_status')).toEqual([]);
  });

  it('two taps before a re-render send one start', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.holdStarts = true));
    const row = screen.getByLabelText('Start now: Tag the release');
    await act(async () => {
      fireEvent.press(row);
      fireEvent.press(row);
    });
    await pump();
    expect(env.sent('bot_assignment_start')).toHaveLength(1);
  });

  it('finds the submitted assignment in the list by its submission id (bots.rs 1079-1090), not only by the id the submit answer carried', async () => {
    const env = await bot({}, (e) => (e.host.tools.bots.submitAnswer = (a) => ({ ...a, id: 'ffffffffffffffff' })));
    await fireEvent.changeText(screen.getByLabelText('New assignment'), 'Update the README');
    await fireEvent.press(screen.getByLabelText('Send assignment'));
    await pump();
    const made = env.bots.assignments.find((a) => a.text === 'Update the README')!;
    expect(env.sent('bot_assignment_start')).toEqual([{ type: 'bot_assignment_start', id: expect.any(String), botId: SAMPLE_BOT, assignmentId: made.id }]);
  });

  it('without assignment runs nothing starts (machines.rs `assignment_runs_online`)', async () => {
    const env = await bot({ botAssignmentRuns: false });
    expect(screen.queryByText('Start now')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Tag the release, queued'));
    await pump();
    expect(env.sent('bot_assignment_start')).toEqual([]);
    expect(env.sent('bot_assignment_status')).toEqual([]);
  });
});


describe('BotScreen', () => {
  it('shows its assignments with their run state', async () => {
    const env = await bot();
    expect(env.sent('bot_assignment_list')).toEqual([{ type: 'bot_assignment_list', id: expect.any(String), botId: SAMPLE_BOT }]);
    expect(screen.getByText('Write the 1.4 changelog')).toBeTruthy();
    const texts = screen.getAllByTestId('assignment-text').map((t) => t.props.children);
    expect(texts).toEqual(['Tag the release', 'Write the 1.4 changelog']);
    expect(screen.getByText('working')).toBeTruthy();
    expect(screen.getByText('queued')).toBeTruthy();
  });

  it('submits an assignment', async () => {
    const env = await bot();
    await fireEvent.changeText(screen.getByLabelText('New assignment'), 'Update the README');
    await fireEvent.press(screen.getByLabelText('Send assignment'));
    await pump();
    expect(env.sent('bot_assignment_submit')).toEqual([
      { type: 'bot_assignment_submit', id: expect.any(String), botId: SAMPLE_BOT, submissionId: expect.stringMatching(/^desktop-[0-9a-f]{16}-bot-\d+$/), text: 'Update the README' },
    ]);
    expect(screen.getByText('Update the README')).toBeTruthy();
  });

  it('deletes only after the confirmation', async () => {
    const env = await bot();
    await fireEvent.press(screen.getByLabelText('Delete bot…'));
    expect(screen.getByText('Delete “Changelog keeper”?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(env.sent('bot_delete')).toEqual([]);
    await fireEvent.press(screen.getByLabelText('Delete bot…'));
    await fireEvent.press(screen.getByLabelText('Delete'));
    await pump();
    expect(env.sent('bot_delete')).toEqual([{ type: 'bot_delete', id: expect.any(String), botId: SAMPLE_BOT }]);
    expect(env.left).toEqual(['deleted']);
  });

  it('reads and appends an assignment’s replies', async () => {
    const env = await bot();
    await fireEvent.press(screen.getByLabelText('Replies to Write the 1.4 changelog'));
    await pump();
    expect(env.sent('bot_assignment_reply_list')).toHaveLength(1);
    expect(screen.getByText('Include the migration notes')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Reply'), 'And the contributors');
    await fireEvent.press(screen.getByLabelText('Send reply'));
    await pump();
    expect(env.sent('bot_assignment_reply_append')).toEqual([
      expect.objectContaining({ type: 'bot_assignment_reply_append', botId: SAMPLE_BOT, text: 'And the contributors', replyId: expect.stringMatching(/^[0-9a-f]{32}$/) }),
    ]);
    expect(screen.getByText('And the contributors')).toBeTruthy();
  });

  it('shows and sets the daily rule when advertised', async () => {
    const env = await bot();
    expect(screen.getByText('Runs Mon–Fri at 09:00, machine time, and starts by itself.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Scheduled work'));
    await fireEvent.press(screen.getByLabelText('Turn off'));
    await pump();
    expect(env.sent('bot_activation_daily_set')).toEqual([{ type: 'bot_activation_daily_set', id: expect.any(String), botId: SAMPLE_BOT, daily: null }]);
    expect(screen.getByText('Scheduled work is off.')).toBeTruthy();
    expect(screen.queryByText('Runs Mon–Fri at 09:00, machine time, and starts by itself.')).toBeNull();
  });

  it('hides the daily rule without botActivations', async () => {
    const env = await bot({ botActivations: false });
    expect(env.sent('bot_activation_daily_get')).toEqual([]);
    expect(screen.queryByLabelText('Scheduled work')).toBeNull();
  });
});

describe('BotScreen with many assignments', () => {
  it('shows the newest 8, then all on Show all', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    for (let i = 1; i <= 9; i++) {
      env.host.tools.bots.assignments.push({ id: `00000000000001${String(i).padStart(2, '0')}`, botId: SAMPLE_BOT, submissionId: `x${i}`, text: `Extra ${i}`, state: 'queued' });
    }
    await render(
      <FleetProvider fleet={env.fleet}>
        <BotScreen machineId={env.machineId} botId={SAMPLE_BOT} onDeleted={() => undefined} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getAllByTestId('assignment-text')).toHaveLength(8);
    expect(screen.getAllByTestId('assignment-text')[0].props.children).toBe('Extra 9');
    await fireEvent.press(screen.getByLabelText('Show all 11'));
    expect(screen.getAllByTestId('assignment-text')).toHaveLength(11);
  });
});
