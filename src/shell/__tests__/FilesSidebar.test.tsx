import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { StyleSheet } from 'react-native';

import { FleetProvider } from '../../state/FleetContext';
import { toolsFleet } from '../../testing/toolsHost';
import type { ScreenRoute } from '../routes';
import { GitReader } from '../../git/repo';
import { FilesSidebar, type FilesTab } from '../FilesSidebar';
import { pump } from '../../testing/relayHarness';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function sidebar(tab?: FilesTab) {
  const env = await toolsFleet();
  stop = env.stop;
  await pump();
  const screens: ScreenRoute[] = [];
  const view = env.fleet.snapshot().machines.find((m) => m.machine.id === env.machineId)!;
  await render(
    <FleetProvider fleet={env.fleet}>
      <FilesSidebar top={0} machineId={env.machineId} machineName="Workstation" client={env.fleet.client(env.machineId)!} capabilities={view.capabilities} cwd="/home/me/shop" tab={tab} onScreen={(r) => screens.push(r)} />
    </FleetProvider>,
  );
  await pump();
  return { env, screens };
}

describe('Files', () => {
  it('gives its search field a line height of its own on iOS, where a reused field keeps the last one’s', async () => {
    await sidebar();
    const { fontSize, lineHeight } = StyleSheet.flatten(screen.getByLabelText('Search files').props.style);
    expect(lineHeight).toBeCloseTo(fontSize * 1.2);
  });

  it('has no “Memory here”, “Terminal here” or “Git here” in its header: the activity rail picks the section', async () => {
    const { screens } = await sidebar();
    for (const tool of ['Memory here', 'Terminal here', 'Git here']) expect(screen.queryByLabelText(tool)).toBeNull();
    expect(screens).toEqual([]);
  });

  it('an entry’s menu: Open, Copy Path, Copy Relative Path, Terminal here, what it is, and that it is read-only there', async () => {
    const { env, screens } = await sidebar();
    await fireEvent(screen.getByLabelText('README.md, file'), 'longPress');
    const sheet = screen.getByLabelText('README.md sheet');
    expect(within(sheet).getByText('/home/me/shop/README.md')).toBeTruthy();
    expect(within(sheet).getByText('Read-only on Workstation')).toBeTruthy();
    await fireEvent.press(within(sheet).getByLabelText('Copy Path'));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith('/home/me/shop/README.md');
    await fireEvent(screen.getByLabelText('README.md, file'), 'longPress');
    await fireEvent.press(screen.getByLabelText('Copy Relative Path'));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith('README.md');
    await fireEvent(screen.getByLabelText('src, folder'), 'longPress');
    expect(screen.queryByLabelText('Open')).toBeNull();
    await fireEvent.press(within(screen.getByLabelText('src sheet')).getByLabelText('Terminal here'));
    await fireEvent(screen.getByLabelText('README.md, file'), 'longPress');
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(screens).toEqual([
      { name: 'Terminal', machineId: env.machineId, cwd: '/home/me/shop/src' },
      { name: 'File', machineId: env.machineId, path: '/home/me/shop/README.md' },
    ]);
  });

  it('the ⋯ menu: Show Ignored Files lists them, Collapse All folds the open folders', async () => {
    const { env } = await sidebar();
    expect(screen.queryByLabelText('.env, file, hidden')).toBeNull();
    await fireEvent.press(screen.getByLabelText('More'));
    await fireEvent.press(screen.getByLabelText('Show Ignored Files'));
    await pump();
    expect(env.sent('fs_list').some((m) => m.path === '/home/me/shop' && m.showIgnored === true)).toBe(true);
    expect(screen.getByLabelText(/^\.env, file/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('src, folder'));
    await waitFor(() => expect(screen.getByLabelText('src, folder').props.accessibilityState).toMatchObject({ expanded: true }));
    await fireEvent.press(screen.getByLabelText('More'));
    await fireEvent.press(screen.getByLabelText('Collapse All'));
    expect(screen.getByLabelText('src, folder').props.accessibilityState).toMatchObject({ expanded: false });
  });
});

describe('Changes', () => {
  it('says neither clean nor a count while git status could not be read', async () => {
    const status = jest.spyOn(GitReader.prototype, 'status').mockRejectedValue(new Error('no git there'));
    await sidebar();
    status.mockRestore();
    expect(screen.getByTestId('files-changed').props.accessibilityLabel).toBe('Changes: —');
  });

  it('says clean once git status answers with no change', async () => {
    const status = jest.spyOn(GitReader.prototype, 'status').mockResolvedValue({ staged: [], unstaged: [], untracked: [] });
    await sidebar();
    status.mockRestore();
    expect(screen.getByTestId('files-changed').props.accessibilityLabel).toBe('Changes: clean');
  });

  it('groups Staged, Unstaged and Untracked with counts, the name before its folder, and shows a file’s diff', async () => {
    await sidebar();
    await fireEvent.press(screen.getByTestId('files-changed'));
    await waitFor(() => expect(screen.getAllByTestId('changes-group').map((g) => g.props.accessibilityLabel)).toEqual(['Staged, 1', 'Unstaged, 1', 'Untracked, 1']));
    expect(screen.getAllByTestId('change-row').map((r) => r.props.accessibilityLabel)).toEqual(['src/b file.ts, renamed, staged', 'README.md, modified', 'notes/ñandú.txt, untracked']);
    await fireEvent.press(screen.getByLabelText('README.md, modified'));
    expect(await screen.findByText(/A new line/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Untracked, 1'));
    expect(screen.queryByLabelText('notes/ñandú.txt, untracked')).toBeNull();
  });
});

describe('Branches', () => {
  it('falls back to the local branches when the machine can’t list refs', async () => {
    await sidebar();
    await fireEvent.press(screen.getByTestId('files-branch'));
    await waitFor(() => expect(screen.getAllByTestId('branch-row').map((r) => r.props.accessibilityLabel)).toEqual(['main, current', 'feature/checkout']));
  });
});

describe('History', () => {
  it('lists the commits: subject, short hash, author and when', async () => {
    await sidebar('history');
    await pump();
    const rows = screen.getAllByTestId('commit-row').map((r) => r.props.accessibilityLabel);
    expect(rows).toEqual(['Validate the card number, a22fbdf, by Zoë, 3 hours ago', 'Retry payments with backoff, 9c1e0b2, by Zoë, yesterday', 'Add the checkout form, 7b3e2d1, by Ann Lee, 9 days ago']);
  });
});
