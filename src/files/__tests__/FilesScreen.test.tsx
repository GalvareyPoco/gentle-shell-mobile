import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { StyleSheet } from 'react-native';

import { palette } from '../../theme/palette';
import { RelayClient } from '../../relay/client';
import { space, type } from '../../theme';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { FileViewer } from '../ui/FileViewer';
import { FilesScreen } from '../ui/FilesScreen';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

describe('FilesScreen', () => {
  it('starts at home, lists folders first with hidden ones marked, and goes into a folder', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    const files: string[] = [];
    await render(
      <FleetProvider fleet={env.fleet}>
        <FilesScreen machineId={env.machineId} onOpenFile={(path) => files.push(path)} />
      </FleetProvider>,
    );
    await pump();
    expect(env.sent('fs_list')).toEqual([{ type: 'fs_list', id: expect.any(String), path: '/home/me', showIgnored: false }]);
    expect(screen.getAllByTestId('fs-entry').map((e) => e.props.accessibilityLabel)).toEqual([
      'blog, folder',
      'fresh, folder',
      'shop, folder',
      '.bashrc, file, hidden',
      'notes.md, file',
    ]);
    await fireEvent.press(screen.getByLabelText('shop, folder'));
    await pump();
    expect(env.sent('fs_list').at(-1)?.path).toBe('/home/me/shop');
    await fireEvent.press(screen.getByLabelText('README.md, file'));
    expect(files).toEqual(['/home/me/shop/README.md']);
  });

  it('starts in a session’s folder when given one', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <FilesScreen machineId={env.machineId} path="/home/me/shop" onOpenFile={() => undefined} />
      </FleetProvider>,
    );
    await pump();
    expect(env.sent('fs_list').map((m) => m.path)).toEqual(['/home/me/shop']);
    expect(env.sent('browse')).toEqual([]);
  });
});

describe('FileViewer', () => {
  async function open(path: string) {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <FileViewer machineId={env.machineId} path={path} />
      </FleetProvider>,
    );
    await pump();
    return env;
  }

  it('reads up to 512 KiB and shows the text with line numbers', async () => {
    const env = await open('/home/me/shop/src/main.ts');
    expect(env.sent('fs_read')).toEqual([{ type: 'fs_read', id: expect.any(String), path: '/home/me/shop/src/main.ts', limit: 524288 }]);
    expect(screen.getByText('export function main() {')).toBeTruthy();
    expect(screen.getAllByTestId('line-number').map((n) => n.props.children)).toEqual(['1', '2', '3']);
  });

  it('sizes the line-number gutter from the largest number, with room on both sides: a 120-line file fits "120" clear of the edge', async () => {
    const text = Array.from({ length: 120 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
    const data = Uint8Array.from(text, (c) => c.charCodeAt(0));
    const read = jest.spyOn(RelayClient.prototype, 'fsRead').mockResolvedValue({ len: data.length, modified: null, data, truncated: false });
    try {
      await open('/home/me/shop/long.txt');
      const numbers = screen.getAllByTestId('line-number');
      expect(numbers[0].props.children).toBe('1');
      const styles = numbers.map((n) => StyleSheet.flatten(n.props.style) as { width: number; paddingLeft?: number; paddingRight?: number });
      const [first] = styles;
      // The same column for "1" as for "120".
      expect(new Set(styles.map((s) => s.width)).size).toBe(1);
      expect(first.paddingLeft).toBeGreaterThanOrEqual(space.inset);
      expect(first.paddingRight).toBeGreaterThanOrEqual(space.gap);
      // A monospace digit is about 0.6 em: three of them fit between the paddings.
      expect(first.width - (first.paddingLeft ?? 0) - (first.paddingRight ?? 0)).toBeGreaterThanOrEqual(3 * type.mono * 0.6);
    } finally {
      read.mockRestore();
    }
  });

  it('colors code with the theme’s syntax colors, as the app’s code blocks do, and says what the file is', async () => {
    await open('/home/me/shop/src/main.ts');
    const color = (text: string) => (StyleSheet.flatten(screen.getByText(text).props.style) as { color?: string }).color;
    expect(color('export')).toBe(palette.syntax.keyword);
    expect(color('42')).toBe(palette.syntax.number);
    const info = screen.getByLabelText('File info');
    expect(within(info).getByText('3 lines · 40 B · read-only')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Copy Path'));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith('/home/me/shop/src/main.ts');
  });

  it('renders markdown, with the source a tap away', async () => {
    await open('/home/me/shop/README.md');
    expect(screen.getByText('Shop')).toBeTruthy(); // the heading, without its #
    expect(screen.queryByText('# Shop')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show the source'));
    expect(screen.getByText('# Shop')).toBeTruthy();
  });

  it('does not show a binary file', async () => {
    await open('/home/me/shop/logo.png');
    expect(screen.getByText('Binary file · 12 B')).toBeTruthy();
  });

  it('says a large file is shown in part', async () => {
    await open('/home/me/shop/big.log');
    expect(screen.getByText('Showing the first 512.0 KB of 2.0 MB.')).toBeTruthy();
  });

  it('says why a file could not be read', async () => {
    await open('/home/me/shop/missing.txt');
    expect(screen.getByText('Couldn’t read the file: No such file or directory (os error 2)')).toBeTruthy();
  });
});
