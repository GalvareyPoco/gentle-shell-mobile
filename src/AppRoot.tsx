import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { photoChat, recoverPhoto } from './conversation/ui/images';
import { DeepLinkAdd } from './discovery/DeepLinkAdd';
import { HtmlRendererProvider } from './genui';
import { appStorage } from './machines/asyncStorage';
import type { Fleet } from './machines/fleet';
import { RootNavigator } from './navigation/RootNavigator';
import { getTransport } from './relay/index';
import { boot, type Ready } from './state/boot';
import { FleetProvider } from './state/FleetContext';
import { TabsProvider } from './state/TabsContext';
import { colors } from './theme';
import { statusBarStyle } from './theme/appearance';
import { appHtmlRenderer } from './ui/SandboxedHtml';
import { useTheme } from './theme/store';
import { cleanLeftRecordings } from './voice/local/app';

export function AppRoot() {
  useTheme();
  const [ready, setReady] = useState<Ready | null>(null);
  useEffect(() => {
    let live = true;
    let started: Fleet | null = null;
    void cleanLeftRecordings();
    const back = AppState.addEventListener('change', (state) => {
      if (state === 'active') void started?.refresh();
    });
    boot({ transport: getTransport(), storage: appStorage, photoChat }).then((r) => {
      started = r.fleet;
      if (!live) return r.fleet.stop();
      void recoverPhoto((machine) => r.fleet.store.machines.some(({ host, port }) => `${host}:${port}` === machine));
      setReady(r);
    });
    return () => {
      live = false;
      back.remove();
      started?.stop();
    };
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <StatusBar style={statusBarStyle()} />
      {ready ? (
        <FleetProvider fleet={ready.fleet}>
          <TabsProvider store={ready.tabs}>
            <HtmlRendererProvider value={appHtmlRenderer}>
              <View style={{ flex: 1 }}>
                <RootNavigator demo={ready.demo} />
                <DeepLinkAdd />
              </View>
            </HtmlRendererProvider>
          </TabsProvider>
        </FleetProvider>
      ) : (
        <View style={{ flex: 1, backgroundColor: colors.window }} />
      )}
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
