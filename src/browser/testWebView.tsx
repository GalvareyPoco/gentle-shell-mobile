import { forwardRef, useImperativeHandle, useRef, type ComponentProps } from 'react';
import { View } from 'react-native';

export interface RecordedWebView {
  props: Record<string, any>;
  calls: string[];
}

const views: RecordedWebView[] = [];

export function lastView(): RecordedWebView {
  const view = views[views.length - 1];
  if (!view) throw new Error('no WebView rendered');
  return view;
}

export function viewCount(): number {
  return views.length;
}

type Props = ComponentProps<typeof View> & Record<string, unknown>;

export const WebView = forwardRef(function WebView(props: Props, ref) {
  const record = useRef<RecordedWebView | null>(null);
  if (!record.current) {
    record.current = { props, calls: [] };
    views.push(record.current);
  }
  record.current.props = props;
  useImperativeHandle(ref, () => ({
    goBack: () => record.current!.calls.push('goBack'),
    goForward: () => record.current!.calls.push('goForward'),
    reload: () => record.current!.calls.push('reload'),
    stopLoading: () => record.current!.calls.push('stopLoading'),
  }));
  return <View testID={(props.testID as string) ?? 'webview'} />;
});

export default WebView;
