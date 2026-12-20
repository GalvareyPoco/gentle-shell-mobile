// Agent HTML loads inline with scripts on and nothing else: no files, storage, cookies, permissions
// or second window, and no navigation after the first load. react-native-webview hands URLs outside
// `originWhitelist` to `Linking.openURL`, so every origin is let through to
// `onShouldStartLoadWithRequest`, which refuses them.

import { useMemo, useRef, useState, type ComponentType } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView as NativeWebView } from 'react-native-webview';

import { useT } from '../i18n';
import type { HtmlPage, RenderHtml } from '../genui';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';

export interface LoadRequest {
  url: string;
  navigationType?: string;
  isTopFrame?: boolean;
}

/** The props both of the app's WebViews pass, all explicit (not left to a platform default). */
export const HARDENED_WEBVIEW = {
  originWhitelist: ['*'],
  domStorageEnabled: false,
  allowFileAccess: false,
  allowFileAccessFromFileURLs: false,
  allowUniversalAccessFromFileURLs: false,
  allowsLinkPreview: false,
  setSupportMultipleWindows: false,
  javaScriptCanOpenWindowsAutomatically: false,
  mixedContentMode: 'never',
  cacheEnabled: false,
  incognito: true,
  thirdPartyCookiesEnabled: false,
  sharedCookiesEnabled: false,
  useSharedProcessPool: false,
  geolocationEnabled: false,
  mediaPlaybackRequiresUserAction: true,
  // iOS denies camera and microphone requests without asking; react-native-webview 14.0.1 has no
  // Android prop for it, so a patch denies them there (patches/README.md).
  mediaCapturePermissionGrantType: 'deny',
} as const;

export interface HardenedProps {
  originWhitelist: readonly string[];
  domStorageEnabled: boolean;
  allowFileAccess: boolean;
  allowFileAccessFromFileURLs: boolean;
  allowUniversalAccessFromFileURLs: boolean;
  allowsLinkPreview: boolean;
  setSupportMultipleWindows: boolean;
  javaScriptCanOpenWindowsAutomatically: boolean;
  mixedContentMode: 'never';
  cacheEnabled: boolean;
  incognito: boolean;
  thirdPartyCookiesEnabled: boolean;
  sharedCookiesEnabled: boolean;
  useSharedProcessPool: boolean;
  geolocationEnabled: boolean;
  mediaPlaybackRequiresUserAction: boolean;
  mediaCapturePermissionGrantType: 'deny';
  onShouldStartLoadWithRequest(request: LoadRequest): boolean;
  onLoadStart?: () => void;
  onLoadEnd?: () => void;
  onContentProcessDidTerminate?: () => void;
  onRenderProcessGone?: () => void;
}

/** One WebView instance's navigation rule. */
export function firstLoadGuard() {
  let used = false;
  const close = () => {
    used = true;
  };
  return {
    shouldStart(request: LoadRequest): boolean {
      if (used) return false;
      used = true;
      return request.url === 'about:blank' && request.isTopFrame !== false;
    },
    onLoadStart: close,
    onLoadEnd: close,
  };
}

/** How many times a page's renderer may die and be remounted before it is given up. */
export const RENDERER_RESTARTS = 3;

/**
 * A dead renderer (iOS content process, Android render process) leaves a blank view whose reload
 * the guard would refuse; instead the view is remounted (`key={generation}`) with a fresh `guard`.
 */
export function useRendererRestarts() {
  const [mount, setMount] = useState(() => ({ generation: 0, guard: firstLoadGuard() }));
  // Updated at once (not on the next render) so a burst of events sees it.
  const current = useRef(0);
  const { generation } = mount;
  const onDeath = useMemo(
    () => (): boolean => {
      if (current.current !== generation || generation > RENDERER_RESTARTS) return false;
      current.current = generation + 1;
      setMount({ generation: generation + 1, guard: firstLoadGuard() });
      return true;
    },
    [generation],
  );
  return { generation, guard: mount.guard, gaveUp: generation > RENDERER_RESTARTS, onDeath };
}

/** What the html web view gets; typed here (react-native-webview 14's props reduce to `never` under RN 0.88's types). */
interface SandboxProps extends HardenedProps {
  source: { html: string };
  javaScriptEnabled: boolean;
  style: object;
}

const WebView = NativeWebView as unknown as ComponentType<SandboxProps>;

export function SandboxedHtml({ page }: { page: HtmlPage }) {
  useTheme();
  const t = useT();
  const { generation, guard, gaveUp, onDeath } = useRendererRestarts();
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
      {...HARDENED_WEBVIEW}
      source={{ html: page.document }}
      javaScriptEnabled
      onShouldStartLoadWithRequest={guard.shouldStart}
      onLoadStart={guard.onLoadStart}
      onLoadEnd={guard.onLoadEnd}
      onContentProcessDidTerminate={onDeath}
      onRenderProcessGone={onDeath}
      style={styles.page}
    />
  );
}

export const appHtmlRenderer: RenderHtml = (page) => <SandboxedHtml key={`${page.id}:${page.version}`} page={page} />;

const styles = themed(() => StyleSheet.create({
  page: { flex: 1, backgroundColor: '#ffffff' },
  stopped: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.inset },
  stoppedText: { color: colors.muted, fontSize: type.body },
}));
