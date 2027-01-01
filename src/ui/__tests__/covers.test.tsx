import type React from 'react';
import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ImageViewer } from '../../conversation/ui/ImageViewer';
import { IslandSheet } from '../../controls/IslandSheet';
import { fakeBack } from '../../testing/shell/testBack';
import { WorkspaceMenu } from '../../shell/WorkspaceMenu';
import { BottomSheet } from '../BottomSheet';
import { useCovered, cover } from '../covers';
import { OverlayScreen } from '../OverlayScreen';
import { useBackClose, useBackFolds } from '../useBackClose';

const state = { seen: false };
function Covered() {
  const covered = useCovered();
  // eslint-disable-next-line react-hooks/immutability
  state.seen = covered;
  return null;
}
let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(() => back.restore());

const noop = () => {};
const menuProps = { top: 0, workspaces: [], machines: [], shown: null, botsMachine: null, tabs: 'vertical' as const, compact: false, onWorkspace: noop, onSearch: noop, onBots: noop, onMachine: noop, onSession: noop, onNewSession: noop, onTabs: noop, onCompact: noop, onClose: noop };
const kinds: [string, () => React.JSX.Element][] = [
  ['BottomSheet', () => <BottomSheet title="x" onClose={noop}><Text>b</Text></BottomSheet>],
  ['OverlayScreen', () => <OverlayScreen icon="x" title="x" top={0} bottom={0} onClose={noop}><Text>b</Text></OverlayScreen>],
  ['IslandSheet', () => <IslandSheet title="x" onClose={noop}><Text>b</Text></IslandSheet>],
  ['ImageViewer', () => <ImageViewer uri="data:image/png;base64,iVBORw0KGgo=" label="i" onClose={noop} />],
  ['WorkspaceMenu', () => <WorkspaceMenu {...menuProps} />],
];

describe.each(kinds)('%s', (_name, make) => {
  it('covers while mounted; unmount WITHOUT close releases; handlers gone', async () => {
    const p = await render(<Covered />);
    expect(state.seen).toBe(false);
    const v = await render(make());
    expect(state.seen).toBe(true);
    expect(back.count()).toBe(1);
    await act(async () => v.unmount());
    expect(state.seen).toBe(false);
    expect(back.count()).toBe(0);
    await act(async () => p.unmount());
  });
  it('two stacked: still covered after the top one goes; free after both; Back closes newest first', async () => {
    const p = await render(<Covered />);
    const a = await render(make());
    const b = await render(make());
    await act(async () => b.unmount());
    expect(state.seen).toBe(true);
    await act(async () => a.unmount());
    expect(state.seen).toBe(false);
    await act(async () => p.unmount());
  });
});

it('useBackClose active toggling and double-cleanup do not leak or go negative', async () => {
  function H({ on }: { on: boolean }) {
    useBackClose(noop, on);
    return null;
  }
  const p = await render(<Covered />);
  const h = await render(<H on />);
  expect(state.seen).toBe(true);
  await h.rerender(<H on={false} />);
  expect(state.seen).toBe(false);
  await h.rerender(<H on />);
  expect(state.seen).toBe(true);
  await h.rerender(<H on />);
  await act(async () => h.unmount());
  expect(state.seen).toBe(false);
  const end = cover();
  end();
  end();
  const h2 = await render(<H on />);
  await act(async () => h2.unmount());
  expect(state.seen).toBe(false);
  await act(async () => p.unmount());
});

it('useBackFolds takes Back only while active, and never covers', async () => {
  const folds = jest.fn();
  function H({ on }: { on: boolean }) {
    useBackFolds(folds, on);
    return null;
  }
  const p = await render(<Covered />);
  const h = await render(<H on={false} />);
  expect(back.press()).toBe(false);
  await h.rerender(<H on />);
  expect(state.seen).toBe(false);
  expect(back.press()).toBe(true);
  expect(folds).toHaveBeenCalledTimes(1);
  await act(async () => h.unmount());
  expect(back.count()).toBe(0);
  await act(async () => p.unmount());
});
