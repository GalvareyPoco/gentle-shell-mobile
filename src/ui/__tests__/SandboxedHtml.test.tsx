import { act, render, screen } from '@testing-library/react-native';

import { lastWebView } from '../../testing/webviewMock';
import { SandboxedHtml, appHtmlRenderer } from '../SandboxedHtml';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));

const page = { id: 'p1', version: 1, document: '<!doctype html><p>hi</p>', html: '<p>hi</p>', height: 300, data: null, full: false };

type Ask = (url: string, isTopFrame?: boolean) => boolean;
const asker =
  (props: Record<string, any>): Ask =>
  (url, isTopFrame = true) =>
    props.onShouldStartLoadWithRequest({ url, navigationType: 'other', isTopFrame });

const REFUSED = ['https://example.com/', 'file:///data/data/app/secret', 'intent://scan/#Intent;scheme=zxing;end', 'javascript:alert(1)', 'data:text/html,<p>x</p>'];

describe('SandboxedHtml', () => {
  it('loads only the inline document, with JavaScript and no file access', async () => {
    await render(<SandboxedHtml page={page} />);
    const { props } = lastWebView();
    expect(props.source).toEqual({ html: page.document });
    expect(props.originWhitelist).toEqual(['*']);
    expect(props.javaScriptEnabled).toBe(true);
    expect(props.allowFileAccess).toBe(false);
    expect(props.allowFileAccessFromFileURLs).toBe(false);
    expect(props.allowUniversalAccessFromFileURLs).toBe(false);
    expect(props.setSupportMultipleWindows).toBe(false);
    expect(props.domStorageEnabled).toBe(false);
  });

  it('passes every hardening prop explicitly', async () => {
    await render(<SandboxedHtml page={page} />);
    expect(lastWebView().props).toMatchObject({
      thirdPartyCookiesEnabled: false,
      sharedCookiesEnabled: false,
      useSharedProcessPool: false,
      geolocationEnabled: false,
      mediaPlaybackRequiresUserAction: true,
      mediaCapturePermissionGrantType: 'deny',
      allowsLinkPreview: false,
      setSupportMultipleWindows: false,
      javaScriptCanOpenWindowsAutomatically: false,
      cacheEnabled: false,
      mixedContentMode: 'never',
      incognito: true,
    });
  });

  it('allows the first load and refuses every other request, top frame or sub-frame', async () => {
    await render(<SandboxedHtml page={page} />);
    const ask = asker(lastWebView().props);
    expect(ask('about:blank')).toBe(true);
    expect(ask('about:blank')).toBe(false);
    for (const url of REFUSED) {
      expect(ask(url, true)).toBe(false);
      expect(ask(url, false)).toBe(false);
    }
    expect(ask('about:blank', false)).toBe(false);
  });

  it('never spends the one load on something other than the inline document', async () => {
    for (const url of REFUSED) {
      await render(<SandboxedHtml page={page} />);
      const ask = asker(lastWebView().props);
      expect(ask(url)).toBe(false);
      expect(ask(url, false)).toBe(false);
    }
    await render(<SandboxedHtml page={page} />);
    expect(asker(lastWebView().props)('about:blank', false)).toBe(false); // a sub-frame is never the first load
  });

  it('closes the first-load allowance once the inline document started loading (Android never asks for it)', async () => {
    await render(<SandboxedHtml page={page} />);
    const { props } = lastWebView();
    await act(async () => props.onLoadStart?.({ nativeEvent: { url: 'about:blank' } }));
    expect(asker(lastWebView().props)('about:blank')).toBe(false);
  });

  it.each([
    ['onRenderProcessGone', { didCrash: true }],
    ['onContentProcessDidTerminate', {}],
  ])('remounts after %s and the new view again allows exactly one load', async (event, nativeEvent) => {
    await render(<SandboxedHtml page={page} />);
    const first = lastWebView();
    expect(asker(first.props)('about:blank')).toBe(true);
    await act(async () => first.props[event]({ nativeEvent }));
    const second = lastWebView();
    expect(second).not.toBe(first);
    expect(second.props.source).toEqual({ html: page.document });
    const ask = asker(second.props);
    expect(ask('about:blank')).toBe(true);
    expect(ask('about:blank')).toBe(false);
    expect(ask('https://example.com/')).toBe(false);
    expect(asker(first.props)('about:blank')).toBe(false); // the dead view's allowance stays spent
  });

  it.each(['onContentProcessDidTerminate', 'onRenderProcessGone'])(
    'ignores %s from an earlier view (iOS fires it again when the old view is removed) and remounts once per death of the current one',
    async (event) => {
      await render(<SandboxedHtml page={page} />);
      const first = lastWebView();
      await act(async () => first.props[event]({ nativeEvent: {} }));
      const second = lastWebView();
      expect(second).not.toBe(first);
      // The removed first view reports its death again, many times: nothing changes.
      for (let i = 0; i < 5; i++) await act(async () => first.props[event]({ nativeEvent: {} }));
      expect(lastWebView()).toBe(second);
      expect(screen.queryByText('This page stopped working.')).toBeNull();
      expect(asker(second.props)('about:blank')).toBe(true);
      // The current view dies (and reports it twice): one remount.
      await act(async () => second.props[event]({ nativeEvent: {} }));
      const third = lastWebView();
      expect(third).not.toBe(second);
      await act(async () => second.props[event]({ nativeEvent: {} }));
      expect(lastWebView()).toBe(third);
      expect(screen.queryByText('This page stopped working.')).toBeNull();
    },
  );

  it('stops remounting a page whose renderer keeps dying', async () => {
    await render(<SandboxedHtml page={page} />);
    for (let i = 0; i < 3; i++) {
      const view = lastWebView();
      await act(async () => view.props.onRenderProcessGone({ nativeEvent: { didCrash: true } }));
    }
    const view = lastWebView();
    await act(async () => view.props.onRenderProcessGone({ nativeEvent: { didCrash: true } }));
    expect(screen.queryByTestId('webview')).toBeNull();
    expect(screen.getByText('This page stopped working.')).toBeTruthy();
  });

  it('is the renderer the app gives html surfaces', async () => {
    await render(<>{appHtmlRenderer(page)}</>);
    expect(lastWebView().props.source).toEqual({ html: page.document });
  });
});
