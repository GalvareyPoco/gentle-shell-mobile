// The page's WebView, with the app's hardened WebView settings (ui/SandboxedHtml.tsx).

import { forwardRef, useImperativeHandle, useRef, type ComponentType, type Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView as NativeWebView } from 'react-native-webview';

import { useT } from '../i18n';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { HARDENED_WEBVIEW, useRendererRestarts, type HardenedProps, type LoadRequest } from '../ui/SandboxedHtml';
import { isWebUrl } from './url';

export interface NavState {
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
}

export interface BrowserViewHandle {
  goBack(): void;
  goForward(): void;
  reload(): void;
}

/** http(s) in the page and its frames; a blank frame; nothing else. */
export function browserGuard(request: LoadRequest): boolean {
  if (isWebUrl(request.url)) return true;
  return request.isTopFrame === false && (request.url === 'about:blank' || request.url === 'about:srcdoc');
}

interface PageProps extends Omit<HardenedProps, 'onShouldStartLoadWithRequest'> {
  source: { uri: string };
  javaScriptEnabled: boolean;
  onShouldStartLoadWithRequest(request: LoadRequest): boolean;
  onNavigationStateChange(state: Partial<NavState> & { url?: string }): void;
  onOpenWindow(event: { nativeEvent: { targetUrl?: string } }): void;
  style: object;
  ref?: Ref<BrowserViewHandle>;
}

/** react-native-webview 14's props reduce to `never` under RN 0.88's types (SandboxedHtml.tsx). */
const WebView = NativeWebView as unknown as ComponentType<PageProps>;

export interface BrowserWebViewProps {
  url: string;
  onNav(state: NavState): void;
  onOpen(url: string): void;
}

export const BrowserWebView = forwardRef<BrowserViewHandle, BrowserWebViewProps>(function BrowserWebView({ url, onNav, onOpen }, ref) {
  useTheme();
  const t = useT();
  const { generation, gaveUp, onDeath } = useRendererRestarts();
  const view = useRef<BrowserViewHandle | null>(null);
  useImperativeHandle(ref, () => ({
    goBack: () => view.current?.goBack(),
    goForward: () => view.current?.goForward(),
    reload: () => view.current?.reload(),
  }));
  if (gaveUp) {
    return (
      <View style={styles.stopped}>
        <Text style={styles.stoppedText}>{t('native.ui.page_stopped')}</Text>
      </View>
    );
  }
  return (
    <WebView
      key={generation}
      ref={view}
      {...HARDENED_WEBVIEW}
      source={{ uri: url }}
      javaScriptEnabled
      onShouldStartLoadWithRequest={browserGuard}
      onNavigationStateChange={(s) => onNav({ url: s.url ?? url, canGoBack: !!s.canGoBack, canGoForward: !!s.canGoForward, loading: !!s.loading })}
      onOpenWindow={(e) => {
        const target = e.nativeEvent.targetUrl;
        if (target && isWebUrl(target)) onOpen(target);
      }}
      onContentProcessDidTerminate={onDeath}
      onRenderProcessGone={onDeath}
      style={styles.page}
    />
  );
});

const styles = themed(() => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.well },
  stopped: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.inset },
  stoppedText: { color: colors.muted, fontSize: type.body },
}));
