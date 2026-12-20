import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { View } from 'react-native';

import { SheetHost } from '../../ui/SheetHost';
import { AddMachineSheet, EndSessionSheet, ShellMenuSheet, TabMenuSheet } from '../ShellSheets';
import { fakeBack } from '../testBack';

let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(() => back.restore());

/** `sheet` opened from inside a narrow view, under the root's host. */
const hosted = (sheet: React.ReactNode) =>
  render(
    <SheetHost>
      <View testID="opener" style={{ width: 120 }}>
        {sheet}
      </View>
    </SheetHost>,
  );
const host = () => within(screen.getByTestId('sheet-host'));
const opener = () => within(screen.getByTestId('opener'));

describe('ShellMenuSheet', () => {
  it('draws in the root host, and each row asks for its intent', async () => {
    const on = { onSessions: jest.fn(), onProfiles: jest.fn(), onProviders: jest.fn(), onSettings: jest.fn(), onUsage: jest.fn(), onOpenPage: jest.fn(), onAbout: jest.fn(), onClose: jest.fn() };
    await hosted(<ShellMenuSheet {...on} />);
    expect(opener().queryByLabelText('Menu sheet')).toBeNull();
    expect(host().getByLabelText('Menu sheet')).toBeTruthy();
    const rows: [string, jest.Mock][] = [
      ['Sessions', on.onSessions],
      ['Profiles', on.onProfiles],
      ['Providers', on.onProviders],
      ['Settings', on.onSettings],
      ['Usage & stats', on.onUsage],
      ['Open a page…', on.onOpenPage],
      ['About', on.onAbout],
    ];
    for (const [label, fn] of rows) {
      await fireEvent.press(host().getByLabelText(label));
      expect(fn).toHaveBeenCalledTimes(1);
    }
    expect(on.onClose).not.toHaveBeenCalled();
  });

  it('offers Sessions and Profiles only when asked to', async () => {
    await hosted(<ShellMenuSheet onProviders={jest.fn()} onSettings={jest.fn()} onUsage={jest.fn()} onOpenPage={jest.fn()} onAbout={jest.fn()} onClose={jest.fn()} />);
    expect(host().queryByLabelText('Sessions')).toBeNull();
    expect(host().queryByLabelText('Profiles')).toBeNull();
    expect(host().getByLabelText('Providers')).toBeTruthy();
  });

  it('closes on Back', async () => {
    const onClose = jest.fn();
    await hosted(<ShellMenuSheet onProviders={jest.fn()} onSettings={jest.fn()} onUsage={jest.fn()} onOpenPage={jest.fn()} onAbout={jest.fn()} onClose={onClose} />);
    expect(back.press()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('AddMachineSheet', () => {
  it('draws in the root host: scan a QR or enter an address', async () => {
    const onScan = jest.fn();
    const onAddress = jest.fn();
    await hosted(<AddMachineSheet onScan={onScan} onAddress={onAddress} onClose={jest.fn()} />);
    expect(opener().queryByLabelText('Add a machine sheet')).toBeNull();
    await fireEvent.press(host().getByLabelText('Scan a QR code'));
    await fireEvent.press(host().getByLabelText('Enter an address'));
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onAddress).toHaveBeenCalledTimes(1);
  });
});

describe('TabMenuSheet', () => {
  it('draws in the root host: leave running, close others, end on its machine', async () => {
    const on = { onLeave: jest.fn(), onCloseOthers: jest.fn(), onEnd: jest.fn(), onClose: jest.fn() };
    await hosted(<TabMenuSheet title="Fix the bug" machine="box" {...on} />);
    expect(opener().queryByLabelText('Tab menu')).toBeNull();
    expect(host().getByLabelText('Tab menu')).toBeTruthy();
    expect(host().getByText('Fix the bug')).toBeTruthy();
    await fireEvent.press(host().getByLabelText('Leave running in background'));
    await fireEvent.press(host().getByLabelText('Close other tabs'));
    await fireEvent.press(host().getByLabelText('End it on box'));
    expect(on.onLeave).toHaveBeenCalledTimes(1);
    expect(on.onCloseOthers).toHaveBeenCalledTimes(1);
    expect(on.onEnd).toHaveBeenCalledTimes(1);
  });
});

describe('EndSessionSheet', () => {
  it('draws in the root host with the session, its machine and a failure before', async () => {
    const onConfirm = jest.fn();
    await hosted(<EndSessionSheet title="Fix the bug" machine="box" error="machine gone" onConfirm={onConfirm} onCancel={jest.fn()} />);
    expect(opener().queryByLabelText('Close “Fix the bug”? sheet')).toBeNull();
    expect(host().getByLabelText('Close “Fix the bug”? sheet')).toBeTruthy();
    expect(host().getByText('End "Fix the bug" on box: its agent stops')).toBeTruthy();
    expect(host().getByText(/machine gone/)).toBeTruthy();
    await fireEvent.press(host().getByLabelText('End it on box'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
