import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { BrowserStore } from '../../browser/store';
import { lastView } from '../../browser/testWebView';
import type { Fleet } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import { FleetProvider } from '../../state/FleetContext';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { TabsProvider } from '../../state/TabsContext';
import { fakeBack } from '../testBack';
import { marksFleet } from '../testShell';
import { pump } from '../../testing/relayHarness';
import { restoreWindow, setWindow } from '../testWindow';
import { Shell } from '../Shell';

jest.mock('react-native-webview', () => jest.requireActual('../../browser/testWebView'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  await restoreWindow();
});

async function mount(fleet: Fleet, browser: BrowserStore, probe = jest.fn(async () => true)) {
  const tabs = await TabStore.load(new MemoryStorage());
  const layout = await LayoutStore.load(new MemoryStorage());
  await render(
    <FleetProvider fleet={fleet}>
      <TabsProvider store={tabs}>
        <Shell onScreen={() => undefined} layout={layout} browser={browser} probe={probe} />
      </TabsProvider>
    </FleetProvider>,
  );
  await pump();
  return { tabs, probe };
}

async function shell(browser = new BrowserStore(new MemoryStorage())) {
  const env = await marksFleet();
  stop = env.stop;
  const { probe } = await mount(env.fleet, browser);
  return { env, browser, probe };
}

const openFromMenu = async () => {
  await act(async () => fireEvent.press(screen.getByLabelText('Menu')));
  await act(async () => fireEvent.press(screen.getByLabelText('Open a page…')));
};

describe('opening a page', () => {
  it('opens a blank card from the menu, and the address typed loads in it', async () => {
    const { browser } = await shell();
    await openFromMenu();
    expect(screen.getByTestId('browser-sheet')).toBeTruthy();
    expect(screen.getByText('New page')).toBeTruthy();
    await act(async () => fireEvent.changeText(screen.getByPlaceholderText('Web address'), 'example.com'));
    await act(async () => fireEvent.press(screen.getByLabelText('Open')));
    await pump();
    expect(browser.snapshot().pages).toMatchObject([{ url: 'https://example.com', shown: true }]);
    expect(lastView().props.source).toEqual({ uri: 'https://example.com' });
  });

  it('opens a blank card from the palette’s “Open a page…” command', async () => {
    await shell();
    await act(async () => fireEvent.press(screen.getByLabelText('Search')));
    await act(async () => fireEvent.changeText(screen.getByLabelText('Search commands, workspaces, files…'), 'open a page'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Open a page…' })));
    expect(screen.getByTestId('browser-sheet')).toBeTruthy();
    expect(screen.getByPlaceholderText('Web address')).toBeTruthy();
  });

  it('refuses a file: address in the card with a clear message', async () => {
    const { browser } = await shell();
    await openFromMenu();
    await act(async () => fireEvent.changeText(screen.getByPlaceholderText('Web address'), 'file:///etc/passwd'));
    await act(async () => fireEvent.press(screen.getByLabelText('Open')));
    expect(screen.getByText('file: addresses don’t open here. Only http:// and https:// pages open in the browser.')).toBeTruthy();
    expect(browser.snapshot().pages).toMatchObject([{ url: '' }]);
  });
});

describe('Back on a phone', () => {
  it('closes the card (the page stays in the tray), then goes on with the shell’s rule', async () => {
    const { browser } = await shell();
    browser.openUser('https://example.com/');
    expect(await screen.findByTestId('browser-sheet')).toBeTruthy();
    await act(async () => void back.press());
    expect(screen.queryByTestId('browser-card')).toBeNull();
    expect(browser.snapshot().pages).toMatchObject([{ url: 'https://example.com/', shown: false }]);
    // Nothing else is open: Back now leaves.
    let handled = true;
    await act(async () => void (handled = back.press()));
    expect(handled).toBe(false);
  });

  it('closes a sheet over the card first', async () => {
    const { browser } = await shell();
    browser.openUser('https://example.com/');
    await pump();
    await act(async () => fireEvent.press(screen.getByLabelText('Menu')));
    await act(async () => void back.press());
    expect(screen.queryByLabelText('Open a page…')).toBeNull();
    expect(screen.getByTestId('browser-card')).toBeTruthy();
  });
});

describe('docked or floating by width', () => {
  it('is a sheet-like card on a phone, floats on a wide window, and docks in the right column when asked', async () => {
    const browser = new BrowserStore(new MemoryStorage());
    browser.openUser('https://example.com/');
    await shell(browser);
    expect(screen.getByTestId('browser-sheet')).toBeTruthy();
    expect(screen.queryByLabelText('Dock to the right')).toBeNull();

    await setWindow(1366, 1024);
    expect(await screen.findByTestId('browser-floating')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('Dock to the right')));
    expect(browser.snapshot().docked).toBe(true);
    expect(screen.getByTestId('browser-docked')).toBeTruthy();
    expect(screen.queryByTestId('browser-floating')).toBeNull();

    // Docked, Back passes it by, as the docked sidebars.
    await act(async () => void back.press());
    expect(screen.getByTestId('browser-docked')).toBeTruthy();

    // Back on a phone's width the docked choice gives a sheet-like card again.
    await setWindow(412, 915);
    expect(await screen.findByTestId('browser-sheet')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('Close')));
    expect(browser.snapshot().pages).toEqual([]);
  });
});

describe('pages an agent opens', () => {
  it('waits in the title bar’s tray, which opens it through the machine’s address when the port answers', async () => {
    const { env, browser, probe } = await shell();
    expect(screen.queryByLabelText('Open or manage browser pages')).toBeNull();
    const conn = env.transport.connections[0];
    await act(async () =>
      conn.deliver({
        type: 'event',
        session: 'w1',
        record: { type: 'tool_execution_end', toolCallId: 'c1', toolName: 'bash_background', result: { content: [{ type: 'text', text: '  ➜  Local:   http://localhost:5173/' }] }, isError: false },
      }),
    );
    await pump();
    expect(browser.snapshot().pages).toMatchObject([{ url: 'http://localhost:5173/', agent: true, shown: false, machineId: env.machineId, source: 'Busy one' }]);
    // Nothing shows on its own.
    expect(screen.queryByTestId('browser-card')).toBeNull();
    await act(async () => fireEvent.press(screen.getByLabelText('Open or manage browser pages')));
    expect(screen.getByText('Pages')).toBeTruthy();
    expect(screen.getByText('Busy one  ·  localhost:5173/')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('localhost:5173')));
    expect(await screen.findByTestId('browser-card')).toBeTruthy();
    expect(probe).toHaveBeenCalledWith('http://box:5173/');
    expect(lastView().props.source).toEqual({ uri: 'http://box:5173/' });
  });

  it('closes a page and opens a new one from the tray', async () => {
    const { env, browser } = await shell();
    await act(async () =>
      env.transport.connections[0].deliver({
        type: 'event',
        session: 'n1',
        record: { type: 'extension_ui_request', id: 'n', method: 'notify', message: 'Design canvas: http://127.0.0.1:4100/tok/d/login/' },
      }),
    );
    await pump();
    expect(browser.snapshot().pages).toMatchObject([{ design: true, source: 'Asks a question' }]);
    await act(async () => fireEvent.press(screen.getByLabelText('Open or manage browser pages')));
    expect(screen.getByText('Design · login')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('Close Design · login')));
    expect(browser.snapshot().pages).toEqual([]);
    browser.agentWeb('http://localhost:3000/', env.machineId, 'Busy one');
    await pump();
    await act(async () => fireEvent.press(screen.getByLabelText('Open or manage browser pages')));
    await act(async () => fireEvent.press(screen.getByLabelText('New page')));
    expect(screen.getByPlaceholderText('Web address')).toBeTruthy();
  });
});
