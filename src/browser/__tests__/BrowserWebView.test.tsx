import { act, render } from '@testing-library/react-native';
import { createRef } from 'react';

import { HARDENED_WEBVIEW } from '../../ui/SandboxedHtml';
import { BrowserWebView, browserGuard, type BrowserViewHandle } from '../BrowserWebView';
import { lastView } from '../../testing/browser/testWebView';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/browser/testWebView'));

const REFUSED = [
  'file:///data/data/com.gentlemobile.app/files/secret',
  'content://com.android.contacts/contacts',
  'intent://scan/#Intent;scheme=zxing;end',
  'javascript:alert(1)',
  'data:text/html,<p>x</p>',
  'blob:https://example.com/1',
  'gentlemobile://pair',
  'tel:123',
  'mailto:me@example.com',
  'market://details?id=x',
];

describe('browserGuard', () => {
  it('lets http(s) pages load, in the page and in its frames', () => {
    for (const url of ['https://example.com/', 'http://100.64.0.2:5173/app']) {
      expect(browserGuard({ url, isTopFrame: true })).toBe(true);
      expect(browserGuard({ url, isTopFrame: false })).toBe(true);
    }
  });

  it('refuses every other scheme, in the page and in its frames', () => {
    for (const url of REFUSED) {
      expect(browserGuard({ url, isTopFrame: true })).toBe(false);
      expect(browserGuard({ url, isTopFrame: false })).toBe(false);
    }
  });

  it('lets a frame be blank, never the page', () => {
    expect(browserGuard({ url: 'about:blank', isTopFrame: false })).toBe(true);
    expect(browserGuard({ url: 'about:srcdoc', isTopFrame: false })).toBe(true);
    expect(browserGuard({ url: 'about:blank', isTopFrame: true })).toBe(false);
  });
});

describe('BrowserWebView', () => {
  it('loads the page with every hardening prop the html surfaces pass', async () => {
    await render(<BrowserWebView url="https://example.com/" onNav={jest.fn()} onOpen={jest.fn()} />);
    const { props } = lastView();
    expect(props).toMatchObject({ ...HARDENED_WEBVIEW, source: { uri: 'https://example.com/' }, javaScriptEnabled: true });
    expect(props).toMatchObject({
      allowFileAccess: false,
      allowFileAccessFromFileURLs: false,
      allowUniversalAccessFromFileURLs: false,
      thirdPartyCookiesEnabled: false,
      sharedCookiesEnabled: false,
      setSupportMultipleWindows: false,
      javaScriptCanOpenWindowsAutomatically: false,
      mixedContentMode: 'never',
      geolocationEnabled: false,
      mediaCapturePermissionGrantType: 'deny',
      incognito: true,
    });
    expect(props.onShouldStartLoadWithRequest({ url: 'file:///etc/hosts', isTopFrame: true })).toBe(false);
    expect(props.onShouldStartLoadWithRequest({ url: 'https://example.com/next', isTopFrame: true })).toBe(true);
  });

  it('gives the page no bridge to the app and starts no download', async () => {
    await render(<BrowserWebView url="https://example.com/" onNav={jest.fn()} onOpen={jest.fn()} />);
    const { props } = lastView();
    for (const prop of ['onMessage', 'injectedJavaScript', 'injectedJavaScriptBeforeContentLoaded', 'injectedJavaScriptObject', 'onFileDownload', 'allowsBackForwardNavigationGestures']) {
      expect(props[prop]).toBeUndefined();
    }
  });

  it('opens a popup’s http(s) page in the same card, and nothing else', async () => {
    const onOpen = jest.fn();
    await render(<BrowserWebView url="https://example.com/" onNav={jest.fn()} onOpen={onOpen} />);
    const { props } = lastView();
    props.onOpenWindow({ nativeEvent: { targetUrl: 'https://example.com/popup' } });
    props.onOpenWindow({ nativeEvent: { targetUrl: 'file:///etc/hosts' } });
    props.onOpenWindow({ nativeEvent: { targetUrl: 'javascript:alert(1)' } });
    expect(onOpen.mock.calls).toEqual([['https://example.com/popup']]);
  });

  it('tells the card where the page went and whether it can go back or forward', async () => {
    const onNav = jest.fn();
    await render(<BrowserWebView url="https://example.com/" onNav={onNav} onOpen={jest.fn()} />);
    await act(async () => lastView().props.onNavigationStateChange({ url: 'https://example.com/b', title: 'B', canGoBack: true, canGoForward: false, loading: false }));
    expect(onNav).toHaveBeenLastCalledWith({ url: 'https://example.com/b', canGoBack: true, canGoForward: false, loading: false });
  });

  it('goes back, forward and reloads through its handle', async () => {
    const ref = createRef<BrowserViewHandle>();
    await render(<BrowserWebView ref={ref} url="https://example.com/" onNav={jest.fn()} onOpen={jest.fn()} />);
    ref.current!.goBack();
    ref.current!.goForward();
    ref.current!.reload();
    expect(lastView().calls).toEqual(['goBack', 'goForward', 'reload']);
  });

  it('remounts after its renderer dies', async () => {
    await render(<BrowserWebView url="https://example.com/" onNav={jest.fn()} onOpen={jest.fn()} />);
    const first = lastView();
    await act(async () => first.props.onRenderProcessGone({ nativeEvent: { didCrash: true } }));
    expect(lastView()).not.toBe(first);
    expect(lastView().props.source).toEqual({ uri: 'https://example.com/' });
  });
});
