import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { StyleSheet } from 'react-native';

import { FleetProvider } from '../../state/FleetContext';
import { toolsFleet } from '../../testing/toolsHost';
import type { ScreenRoute } from '../routes';
import { GitReader } from '../../git/repo';
import { FilesSidebar, type FilesTab } from '../FilesSidebar';
import { pump } from '../../testing/relayHarness';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function sidebar(tab?: FilesTab, at: { turning?: boolean; seen?: boolean } = {}) {
  const env = await toolsFleet();
  stop = env.stop;
  await pump();
  const screens: ScreenRoute[] = [];
  const view = env.fleet.snapshot().machines.find((m) => m.machine.id === env.machineId)!;
  const draw = (now: typeof at & { tab?: FilesTab }) => (
    <FleetProvider fleet={env.fleet}>
      <FilesSidebar top={0} machineId={env.machineId} machineName="Workstation" client={env.fleet.client(env.machineId)!} capabilities={view.capabilities} cwd="/home/me/shop" tab={tab} onScreen={(r) => screens.push(r)} {...now} />
    </FleetProvider>
  );
  const { rerender } = await render(draw(at));
  await pump();
  const show = async (now: Parameters<typeof draw>[0]) => {
    await rerender(draw(now));
    await pump();
  };
  const git = (word: string) => env.sent('exec').filter((m) => (m.argv as string[]).includes(word)).length;
  return { env, screens, show, git };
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

describe('searching files', () => {
  const type = async (text: string) => {
    await fireEvent.changeText(screen.getByLabelText('Search files'), text);
    await pump();
  };
  const found = () => screen.queryAllByTestId('tree-entry').map((row) => row.props.accessibilityLabel);

  it('finds a file in a folder never opened, says where it is, and opens it', async () => {
    const { env, screens } = await sidebar();
    expect(env.sent('fs_list').map((m) => m.path)).toEqual(['/home/me/shop']);
    await type('main');
    const row = screen.getByLabelText('main.ts, file, src');
    await fireEvent.press(row);
    expect(screens).toEqual([{ name: 'File', machineId: env.machineId, path: '/home/me/shop/src/main.ts' }]);
  });

  it('keeps finding the folders and files on show, each once', async () => {
    await sidebar();
    await type('readme');
    expect(found().filter((label) => label.startsWith('README.md'))).toHaveLength(1);
    await type('src');
    expect(found()).toContain('src, folder');
  });

  it.each([['en', 'Search files', 'No files match'], ['es', 'Buscar archivos', 'Ningún archivo coincide']] as const)('says when nothing matches, once it has looked everywhere (%s)', async (language, field, none) => {
    setLanguageForTest(language);
    try {
      await sidebar();
      await fireEvent.changeText(screen.getByLabelText(field), 'zzqqxx');
      await pump();
      expect(found()).toEqual([]);
      expect(screen.getByText(none)).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText(field), '');
      expect(screen.queryByText(none)).toBeNull();
    } finally {
      resetLanguageForTest();
    }
  });
});

describe('Git read again', () => {
  const changes = () => screen.queryAllByTestId('change-row').map((r) => r.props.accessibilityLabel);
  const clean = { staged: [], unstaged: [], untracked: [] };

  it('when the turn of its session ends, not before, with what was on screen kept meanwhile', async () => {
    const { show, git } = await sidebar('changes', { turning: false });
    expect(git('status')).toBe(1);
    await show({ turning: true });
    expect(git('status')).toBe(1);
    let answer = (_: typeof clean) => undefined as void;
    const status = jest.spyOn(GitReader.prototype, 'status').mockImplementation(() => new Promise((done) => (answer = done)));
    try {
      const before = changes();
      expect(before.length).toBeGreaterThan(0);
      await show({ turning: false });
      expect(status).toHaveBeenCalledTimes(1);
      expect(changes()).toEqual(before);
      await act(async () => answer(clean));
      expect(changes()).toEqual([]);
      expect(screen.getByText('Working tree clean')).toBeTruthy();
    } finally {
      status.mockRestore();
    }
  });

  it('not while hidden: once, when it is on screen again', async () => {
    const { show, git } = await sidebar('changes', { turning: true, seen: true });
    await show({ turning: true, seen: false });
    await show({ turning: false, seen: false });
    expect(git('status')).toBe(1);
    await show({ turning: false, seen: true });
    expect(git('status')).toBe(2);
  });

  it('reads nothing while it was never on screen', async () => {
    const { show, git } = await sidebar('changes', { seen: false });
    expect(git('status')).toBe(0);
    await show({ seen: true });
    expect(git('status')).toBe(1);
  });

  it('when Git is picked from Files, and with Refresh, which Files keeps in its menu', async () => {
    const { show, git } = await sidebar('files');
    expect(screen.queryByLabelText('Refresh')).toBeNull();
    const before = git('status');
    await show({ tab: 'changes' });
    expect(git('status')).toBe(before + 1);
    await fireEvent.press(screen.getByLabelText('Refresh'));
    await pump();
    expect(git('status')).toBe(before + 2);
  });

  it.each(['branches', 'history'] as const)('%s too', async (tab) => {
    const { show, git } = await sidebar(tab, { turning: true });
    const word = tab === 'history' ? 'log' : 'branch';
    const before = git(word);
    expect(before).toBeGreaterThan(0);
    await show({ turning: false });
    expect(git(word)).toBeGreaterThan(before);
  });

  it('an unfolded diff is read again too, its old lines kept meanwhile', async () => {
    const { show } = await sidebar('changes', { turning: true });
    await fireEvent.press(screen.getByLabelText('README.md, modified'));
    expect(await screen.findByText(/A new line/)).toBeTruthy();
    let answer = (_: string) => undefined as void;
    const diff = jest.spyOn(GitReader.prototype, 'diff').mockImplementation(() => new Promise((done) => (answer = done)));
    try {
      await show({ turning: false });
      expect(diff).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/A new line/)).toBeTruthy();
      await act(async () => answer('@@ -1 +1 @@\n-old\n+Another line\n'));
      expect(screen.getByText(/Another line/)).toBeTruthy();
      expect(screen.queryByText(/A new line/)).toBeNull();
    } finally {
      diff.mockRestore();
    }
  });
});
