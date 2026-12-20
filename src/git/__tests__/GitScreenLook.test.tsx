import { act, render, screen, within } from '@testing-library/react-native';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { colors } from '../../theme';
import { GitScreen } from '../ui/GitScreen';

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

const flat = (el: { props: Record<string, unknown> }): Record<string, unknown> => Object.assign({}, ...[el.props.style].flat(4).filter(Boolean));

describe('GitScreen changes rows', () => {
  it('shows the name, then the folder faint, then the status letter in its color', async () => {
    const env = await toolsFleet({});
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <GitScreen machineId={env.machineId} cwd="/home/me/shop" />
      </FleetProvider>,
    );
    await pump();
    const row = within(screen.getByTestId('git-change-staged:src/b file.ts'));
    expect(row.getByText('b file.ts')).toBeTruthy();
    expect(flat(row.getByText('src')).color).toBe(colors.faint);
    expect(flat(row.getByText('R')).color).toBe(colors.info);
    const readme = within(screen.getByTestId('git-change-unstaged:README.md'));
    expect(readme.getByText('README.md')).toBeTruthy();
    expect(flat(readme.getByText('M')).color).toBe(colors.warning);
  });
});
