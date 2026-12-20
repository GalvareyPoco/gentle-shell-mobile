import { forwardRef, useImperativeHandle, useRef, type ComponentProps } from 'react';
import { View } from 'react-native';

export interface MockWebView {
  props: Record<string, any>;
  injected: string[];
}

const views: MockWebView[] = [];

export function lastWebView(): MockWebView {
  const view = views[views.length - 1];
  if (!view) throw new Error('no WebView rendered');
  return view;
}

/** The page posted `message` (as `window.ReactNativeWebView.postMessage`). */
export function pageMessage(message: unknown): void {
  lastWebView().props.onMessage?.({ nativeEvent: { data: JSON.stringify(message) } });
}

type Props = ComponentProps<typeof View> & Record<string, unknown>;

export const WebView = forwardRef(function WebView(props: Props, ref) {
  const record = useRef<MockWebView | null>(null);
  if (!record.current) {
    record.current = { props, injected: [] };
    views.push(record.current);
  }
  record.current.props = props;
  useImperativeHandle(ref, () => ({
    injectJavaScript: (code: string) => record.current!.injected.push(code),
    postMessage: (data: string) => record.current!.injected.push(data),
    reload: () => undefined,
  }));
  return <View testID={(props.testID as string) ?? 'webview'} />;
});

export default WebView;
