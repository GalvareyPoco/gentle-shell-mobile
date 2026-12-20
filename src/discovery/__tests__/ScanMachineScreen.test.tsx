import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import type { PairingEvents } from '../../machines/fleet';
import { PairingStartError } from '../../relay/transport';
import { ScanMachineScreen } from '../ScanMachineScreen';

type Answer = { granted: boolean; status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean; expires: 'never' };
type Scanned = { type: string; data: string };

const mockCamera: {
  answer: Answer;
  requests: number;
  props: { onBarcodeScanned?: (scan: Scanned) => void; enableTorch?: boolean; barcodeScannerSettings?: unknown } | null;
} = {
  answer: { granted: true, status: 'granted', canAskAgain: true, expires: 'never' },
  requests: 0,
  props: null,
};

jest.mock('expo-camera', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    CameraView: (props: Record<string, unknown>) => {
      mockCamera.props = props;
      return React.createElement(View, { testID: 'camera' });
    },
    useCameraPermissions: () => {
      const [permission, setPermission] = React.useState(null);
      const request = async () => {
        mockCamera.requests += 1;
        setPermission(mockCamera.answer);
        return mockCamera.answer;
      };
      return [permission, request, request];
    },
  };
});

const FP = `SHA256:${'A'.repeat(43)}`;
const PAIRING = `gentle-shell://pair?v=1&host=studio.local&port=47470&code=SECRETCODE123&fp=${FP}`;

type PairCall = { link: string; name: string; events: PairingEvents; cancel: jest.Mock };

async function setup(answer: Partial<Answer> = {}, pairs?: (link: string, name: string) => void) {
  mockCamera.answer = { granted: true, status: 'granted', canAskAgain: true, expires: 'never', ...answer };
  mockCamera.requests = 0;
  mockCamera.props = null;
  const onFound = jest.fn();
  const onClose = jest.fn();
  const pairCalls: PairCall[] = [];
  const onPair = (link: string, name: string, events: PairingEvents) => {
    pairs?.(link, name);
    const cancel = jest.fn();
    pairCalls.push({ link, name, events, cancel });
    return { cancel };
  };
  await render(<ScanMachineScreen onFound={onFound} onClose={onClose} onPair={onPair} />);
  return { onFound, onClose, pairCalls };
}

async function scan(data: string, type = 'qr') {
  const handler = mockCamera.props?.onBarcodeScanned;
  if (!handler) throw new Error('the camera is not scanning');
  await act(async () => handler({ type, data }));
}

describe('ScanMachineScreen', () => {
  it('asks for the camera when it opens, explains why, and scans only QR codes', async () => {
    await setup();
    await act(async () => {});
    expect(mockCamera.requests).toBe(1);
    expect(screen.getByText(/only to read that code/)).toBeTruthy();
    expect(screen.getByTestId('camera')).toBeTruthy();
    expect(mockCamera.props?.barcodeScannerSettings).toEqual({ barcodeTypes: ['qr'] });
  });

  it('offers the settings and the paste field when the camera is refused', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const { onFound } = await setup({ granted: false, status: 'denied', canAskAgain: false });
    await act(async () => {});
    expect(screen.queryByTestId('camera')).toBeNull();
    expect(screen.getByText('Camera access is off')).toBeTruthy();
    expect(screen.queryByText('Allow camera')).toBeNull();
    await act(async () => fireEvent.press(screen.getByText('Open settings')));
    expect(openSettings).toHaveBeenCalledTimes(1);

    await act(async () => fireEvent.changeText(screen.getByLabelText('Paste a link'), 'tailscale://studio.tail1234.ts.net:47471'));
    await act(async () => fireEvent.press(screen.getByText('Use link')));
    expect(screen.getByText('Add studio.tail1234.ts.net?')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Add')));
    expect(onFound).toHaveBeenCalledWith({ host: 'studio.tail1234.ts.net', port: 47471 });
    openSettings.mockRestore();
  });

  it('asks again while the system still lets it', async () => {
    await setup({ granted: false, status: 'denied', canAskAgain: true });
    await act(async () => {});
    await act(async () => fireEvent.press(screen.getByText('Allow camera')));
    expect(mockCamera.requests).toBe(2);
  });

  it('asks before adding a tailnet address, and adds it only after Add', async () => {
    const { onFound } = await setup();
    await act(async () => {});
    await scan('tailscale://studio.tail1234.ts.net:47471');
    expect(screen.getByText('Add studio.tail1234.ts.net?')).toBeTruthy();
    expect(onFound).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByText('Add')));
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(onFound).toHaveBeenCalledWith({ host: 'studio.tail1234.ts.net', port: 47471 });
  });

  it('adds nothing on Cancel and scans again', async () => {
    const { onFound } = await setup();
    await act(async () => {});
    await scan('tailscale://box');
    await act(async () => fireEvent.press(screen.getByText('Cancel')));
    expect(onFound).not.toHaveBeenCalled();
    expect(screen.queryByText('Add box?')).toBeNull();
    expect(mockCamera.props?.onBarcodeScanned).toBeDefined();
  });

  it('says the web address is read as its machine', async () => {
    await setup();
    await act(async () => {});
    await scan('https://studio.tail1234.ts.net/');
    expect(screen.getByText('Add studio.tail1234.ts.net?')).toBeTruthy();
    expect(screen.getByText(/phone web address/)).toBeTruthy();
  });

  it('handles the same code once while it stays in view', async () => {
    const { onFound } = await setup();
    await act(async () => {});
    const handler = mockCamera.props!.onBarcodeScanned!;
    await act(async () => {
      handler({ type: 'qr', data: 'tailscale://box' });
      handler({ type: 'qr', data: 'tailscale://box' });
      handler({ type: 'qr', data: 'tailscale://box' });
    });
    expect(screen.getAllByText('Add box?')).toHaveLength(1);
    expect(mockCamera.props?.onBarcodeScanned).toBeUndefined();
    await act(async () => fireEvent.press(screen.getByText('Add')));
    expect(onFound).toHaveBeenCalledTimes(1);
  });

  it('asks before pairing with a scanned link, never showing its code', async () => {
    const { onFound, pairCalls } = await setup();
    await act(async () => {});
    await scan(PAIRING);
    expect(screen.getByText('Pair with studio.local?')).toBeTruthy();
    expect(screen.queryByText(/SECRETCODE123/)).toBeNull();
    expect(screen.getByLabelText("This phone's name there").props.value).toBe('iPhone');
    expect(pairCalls).toHaveLength(0);
    expect(mockCamera.props?.onBarcodeScanned).toBeUndefined();

    await act(async () => fireEvent.changeText(screen.getByLabelText("This phone's name there"), 'My phone'));
    await act(async () => fireEvent.press(screen.getByText('Pair')));
    expect(pairCalls.map((c) => [c.link, c.name])).toEqual([[PAIRING, 'My phone']]);
    expect(screen.getByText('Connecting to studio.local…')).toBeTruthy();
    expect(onFound).not.toHaveBeenCalled();
  });

  it('shows the code to confirm on the machine while its owner decides, and Cancel stops it', async () => {
    const { pairCalls } = await setup();
    await act(async () => {});
    await scan(PAIRING);
    await act(async () => fireEvent.press(screen.getByText('Pair')));
    await act(async () => pairCalls[0].events.onCode('123 456'));
    expect(screen.getByText('Confirm this code on studio.local: 123 456')).toBeTruthy();
    expect(screen.getByText(/Waiting for the owner of studio\.local/)).toBeTruthy();
    expect(screen.queryByText(/SECRETCODE123/)).toBeNull();

    await act(async () => fireEvent.press(screen.getByText('Cancel')));
    expect(pairCalls[0].cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Confirm this code/)).toBeNull();
    expect(mockCamera.props?.onBarcodeScanned).toBeDefined();
    // Events after cancelling change nothing.
    await act(async () => pairCalls[0].events.onFailed('failed', 'closed'));
    expect(screen.queryByText(/Couldn't pair/)).toBeNull();
  });

  it.each([
    ['code', /wrong, expired or already used/],
    ['declined', /The owner of studio\.local declined this phone/],
    ['unanswered', /Nobody confirmed this phone on studio\.local in time/],
    ['unreachable', /studio\.local can't be reached from this phone/],
    ['timeout', /studio\.local took too long to answer/],
  ] as const)('explains a failed pairing (%s) and offers to scan again', async (kind, text) => {
    const { pairCalls } = await setup();
    await act(async () => {});
    await scan(PAIRING);
    await act(async () => fireEvent.press(screen.getByText('Pair')));
    await act(async () => pairCalls[0].events.onFailed(kind, `${kind}: whatever`));
    expect(screen.getByText("Couldn't pair with studio.local")).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Scan again')));
    expect(screen.queryByText(/Couldn't pair/)).toBeNull();
    expect(mockCamera.props?.onBarcodeScanned).toBeDefined();
  });

  it('a pasted pairing link leaves the field empty, so the link is not shown back', async () => {
    await setup();
    await act(async () => {});
    await act(async () => fireEvent.changeText(screen.getByLabelText('Paste a link'), PAIRING));
    await act(async () => fireEvent.press(screen.getByText('Use link')));
    expect(screen.getByText('Pair with studio.local?')).toBeTruthy();
    expect(screen.getByLabelText('Paste a link').props.value).toBe('');
  });

  it('a link the bridge refuses at once is explained without its contents', async () => {
    await setup({}, () => {
      throw new PairingStartError('link', 'This pairing link can’t be read.');
    });
    await act(async () => {});
    await scan(PAIRING);
    await act(async () => fireEvent.press(screen.getByText('Pair')));
    expect(screen.getByText("Couldn't pair with studio.local")).toBeTruthy();
    expect(screen.getByText(/This pairing link can't be read/)).toBeTruthy();
    expect(screen.queryByText(/SECRETCODE123/)).toBeNull();
  });

  it('an empty name is asked for before pairing', async () => {
    const { pairCalls } = await setup();
    await act(async () => {});
    await scan(PAIRING);
    await act(async () => fireEvent.changeText(screen.getByLabelText("This phone's name there"), '  '));
    expect(screen.getByRole('button', { name: 'Pair' }).props.accessibilityState).toEqual({ disabled: true });
    expect(pairCalls).toHaveLength(0);
  });

  it('shows other content as plain text and keeps scanning', async () => {
    const { onFound } = await setup();
    await act(async () => {});
    await scan('javascript:alert(1)');
    expect(screen.getByText('javascript:alert(1)')).toBeTruthy();
    expect(screen.getByText('Not a machine address')).toBeTruthy();
    expect(mockCamera.props?.onBarcodeScanned).toBeDefined();
    await scan('tailscale://box');
    expect(screen.getByText('Add box?')).toBeTruthy();
    expect(onFound).not.toHaveBeenCalled();
  });

  it('ignores codes that are not QR codes', async () => {
    await setup();
    await act(async () => {});
    await scan('tailscale://box', 'ean13');
    expect(screen.queryByText('Add box?')).toBeNull();
  });

  it('switches the torch and closes', async () => {
    const { onClose } = await setup();
    await act(async () => {});
    expect(mockCamera.props?.enableTorch).toBe(false);
    await act(async () => fireEvent.press(screen.getByLabelText('Torch')));
    expect(mockCamera.props?.enableTorch).toBe(true);
    await act(async () => fireEvent.press(screen.getByLabelText('Close')));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
