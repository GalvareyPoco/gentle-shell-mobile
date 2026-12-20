import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { BrowserCard, type BrowserCardProps } from '../BrowserCard';
import type { BrowserPage } from '../store';
import { lastView, viewCount } from '../testWebView';

jest.mock('react-native-webview', () => jest.requireActual('../testWebView'));

const page = (over: Partial<BrowserPage> = {}): BrowserPage => ({ id: 1, url: 'https://example.com/docs', design: false, agent: false, machineId: null, source: '', shown: true, reloads: 0, ...over });

async function mount(over: Partial<BrowserCardProps> = {}) {
  const props: BrowserCardProps = {
    page: page(),
    placement: { kind: 'sheet' },
    machine: null,
    probe: jest.fn(async () => true),
    onAddress: jest.fn(),
    onHide: jest.fn(),
    onClose: jest.fn(),
    onDock: jest.fn(),
    openExternal: jest.fn(),
    ...over,
  };
  return { props, view: await render(<BrowserCard {...props} />) };
}

const flush = () => act(async () => undefined);

describe('BrowserCard header', () => {
  it('names the page by its host and shows its address', async () => {
    await mount();
    await flush();
    expect(screen.getByText('example.com')).toBeTruthy();
    expect(screen.getByText('example.com/docs')).toBeTruthy();
    expect(lastView().props.source).toEqual({ uri: 'https://example.com/docs' });
  });

  it('names the design canvas by its design', async () => {
    await mount({ page: page({ url: 'http://127.0.0.1:4100/tok/d/login/', design: true, agent: true, machineId: 'm1' }), machine: { name: 'Box', host: '127.0.0.1' } });
    await flush();
    expect(screen.getByText('Design · login')).toBeTruthy();
  });

  it('goes back and forward only when the page can, and reloads', async () => {
    await mount();
    await flush();
    const back = screen.getByLabelText('Back');
    const forward = screen.getByLabelText('Forward');
    expect(back.props.accessibilityState).toMatchObject({ disabled: true });
    expect(forward.props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => lastView().props.onNavigationStateChange({ url: 'https://example.com/b', canGoBack: true, canGoForward: true, loading: false }));
    expect(screen.getByText('example.com/b')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Back'));
    await fireEvent.press(screen.getByLabelText('Forward'));
    await fireEvent.press(screen.getByLabelText('Reload'));
    expect(lastView().calls).toEqual(['goBack', 'goForward', 'reload']);
  });

  it('opens the page shown in the system browser', async () => {
    const { props } = await mount();
    await flush();
    await act(async () => lastView().props.onNavigationStateChange({ url: 'https://example.com/c', canGoBack: true, canGoForward: false, loading: false }));
    await fireEvent.press(screen.getByLabelText('Open in your browser'));
    expect(props.openExternal).toHaveBeenCalledWith('https://example.com/c');
  });

  it('hides and closes', async () => {
    const { props } = await mount();
    await flush();
    await fireEvent.press(screen.getByLabelText('Hide'));
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(props.onHide).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('docks and floats on a wide window, and offers neither on a phone', async () => {
    const floating = await mount({ placement: { kind: 'floating', width: 560, height: 380 } });
    await flush();
    await fireEvent.press(screen.getByLabelText('Dock to the right'));
    expect(floating.props.onDock).toHaveBeenCalledWith(true);
    await floating.view.unmount();
    const docked = await mount({ placement: { kind: 'docked', width: 480 } });
    await flush();
    await fireEvent.press(screen.getByLabelText('Float'));
    expect(docked.props.onDock).toHaveBeenCalledWith(false);
    await docked.view.unmount();
    await mount();
    await flush();
    expect(screen.queryByLabelText('Dock to the right')).toBeNull();
    expect(screen.queryByLabelText('Float')).toBeNull();
  });

  it('reloads when the page is asked to from outside (a canvas refresh)', async () => {
    const { view, props } = await mount();
    await flush();
    await view.rerender(<BrowserCard {...props} page={page({ reloads: 1 })} />);
    await flush();
    expect(lastView().calls).toEqual(['reload']);
  });

  it('edits the address from the header', async () => {
    const { props } = await mount();
    await flush();
    await fireEvent.press(screen.getByLabelText('Edit the address'));
    const field = screen.getByPlaceholderText('Web address');
    await fireEvent.changeText(field, 'docs.rs');
    await fireEvent(field, 'submitEditing');
    expect(props.onAddress).toHaveBeenCalledWith('https://docs.rs');
  });
});

describe('BrowserCard address field (a new page)', () => {
  const blank = () => mount({ page: page({ url: '' }) });

  it('opens what was typed as a web address', async () => {
    const { props } = await blank();
    await flush();
    expect(screen.getByText('New page')).toBeTruthy();
    expect(viewCount()).toBeGreaterThan(0);
    await fireEvent.changeText(screen.getByPlaceholderText('Web address'), 'localhost:3000');
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(props.onAddress).toHaveBeenCalledWith('http://localhost:3000');
  });

  it('refuses another scheme with a clear message, and opens nothing', async () => {
    const { props } = await blank();
    await flush();
    await fireEvent.changeText(screen.getByPlaceholderText('Web address'), 'file:///sdcard/secret.html');
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(screen.getByText('file: addresses don’t open here. Only http:// and https:// pages open in the browser.')).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('Web address'), 'content://media/external/1');
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(screen.getByText('content: addresses don’t open here. Only http:// and https:// pages open in the browser.')).toBeTruthy();
    expect(props.onAddress).not.toHaveBeenCalled();
  });

  it('says what an address looks like when it isn’t one', async () => {
    const { props } = await blank();
    await flush();
    await fireEvent.changeText(screen.getByPlaceholderText('Web address'), 'hello');
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(screen.getByText('Enter a web address, like example.com or localhost:3000')).toBeTruthy();
    expect(props.onAddress).not.toHaveBeenCalled();
  });

  it('has nothing to go back to, reload or open outside', async () => {
    await blank();
    await flush();
    for (const label of ['Back', 'Forward', 'Reload', 'Open in your browser']) expect(screen.getByLabelText(label).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('BrowserCard with an agent’s loopback page', () => {
  const agentPage = page({ url: 'http://localhost:5173/', agent: true, machineId: 'm1', source: 'Fix the login form' });
  const box = { name: 'Workstation', host: '100.101.102.103' };

  it('loads it through the machine’s address when the port answers there', async () => {
    const probe = jest.fn(async () => true);
    await mount({ page: agentPage, machine: box, probe });
    await flush();
    expect(probe).toHaveBeenCalledWith('http://100.101.102.103:5173/');
    expect(lastView().props.source).toEqual({ uri: 'http://100.101.102.103:5173/' });
    // The header keeps the address the agent printed, and says where it is reached.
    expect(screen.getByText('localhost:5173/ · through 100.101.102.103')).toBeTruthy();
    await act(async () => lastView().props.onNavigationStateChange({ url: 'http://100.101.102.103:5173/login', canGoBack: true, canGoForward: false, loading: false }));
    expect(screen.getByText('localhost:5173/login · through 100.101.102.103')).toBeTruthy();
  });

  it('says why it can’t open, loads nothing, and tries again on request', async () => {
    const probe = jest.fn(async () => false);
    const before = viewCount();
    await mount({ page: agentPage, machine: box, probe });
    await flush();
    expect(viewCount()).toBe(before);
    expect(screen.getByText('Can’t reach this page from the phone')).toBeTruthy();
    expect(
      screen.getByText(
        'localhost:5173 is on Workstation’s own loopback, and nothing answers on that port at 100.101.102.103. Make the server listen on the machine’s Tailscale address (for example on 0.0.0.0), or share it with tailscale serve, then try again.',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Open in your browser').props.accessibilityState).toMatchObject({ disabled: true });
    probe.mockImplementation(async () => true);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await flush();
    expect(lastView().props.source).toEqual({ uri: 'http://100.101.102.103:5173/' });
  });

  it('says why when its machine is gone', async () => {
    await mount({ page: agentPage, machine: null });
    await flush();
    expect(screen.getByText('localhost:5173 is on the loopback of the machine that opened it, which isn’t on this phone any more.')).toBeTruthy();
  });
});
