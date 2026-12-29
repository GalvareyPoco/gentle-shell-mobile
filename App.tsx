import { useEffect, useState } from 'react';

import { AppRoot } from './src/AppRoot';
import { startWithLanguage } from './src/i18n/store';
import { appStorage } from './src/machines/asyncStorage';
import { startWithTheme } from './src/theme/appearance';
import { screenBegins } from './src/ui/keyboard';

export default function App() {
  useState(screenBegins);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void startWithLanguage(appStorage)
      .catch(() => undefined)
      .then(() => startWithTheme(appStorage))
      .catch(() => undefined)
      .then(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);
  return ready ? <AppRoot /> : null;
}
