import { useCallback, useRef, useState } from 'react';

import type { LeaveGuard } from '../profiles/ProfilesEditor';
import type { PaletteCategory } from './palette';
import type { ScreenRoute } from './routes';
import type { ConfigPage } from './ShellOverlays';

export type Overlay =
  | { kind: 'palette'; category?: PaletteCategory }
  | { kind: 'workspaces' }
  | { kind: 'layout' }
  | { kind: 'notices' }
  | { kind: 'menu' }
  | { kind: 'addMachine' }
  | { kind: 'pages' }
  | { kind: 'sessions' }
  | { kind: 'usage' }
  | { kind: 'providers' }
  | { kind: 'config'; pages: ConfigPage[] }
  | { kind: 'tab'; key: string }
  | { kind: 'end'; key: string; error?: string }
  | { kind: 'rename'; machineId: string }
  | { kind: 'remove'; machineId: string };

export function configPage(route: ScreenRoute): ConfigPage | null {
  if (route.name === 'SettingsPage') return { kind: 'page', page: route.page };
  if (route.name === 'Profiles') return { kind: 'profiles', machineId: route.machineId, sessionId: route.sessionId };
  if (route.name === 'Providers') return { kind: 'providers', machineId: route.machineId, provider: route.provider };
  return null;
}

export interface Overlays {
  overlay: Overlay | null;
  open(next: Overlay | null): void;
  close(): void;
  openConfig(page: ConfigPage): void;
  pageBack(): void;
  replace(next: Overlay | null): void;
  leave(go: () => void): void;
  switchTab(go: () => void): void;
  registerGuard(guard: LeaveGuard | null): void;
}

export function useOverlays(): Overlays {
  const [overlay, replace] = useState<Overlay | null>(null);
  const guard = useRef<LeaveGuard | null>(null);
  const registerGuard = useCallback((g: LeaveGuard | null) => {
    guard.current = g;
  }, []);
  const leave = useCallback((go: () => void) => {
    if (!guard.current?.(go)) go();
  }, []);
  const open = useCallback((next: Overlay | null) => leave(() => replace(next)), [leave]);
  const close = useCallback(() => open(null), [open]);
  const openConfig = useCallback((page: ConfigPage) => open({ kind: 'config', pages: [page] }), [open]);
  return {
    overlay,
    open,
    close,
    openConfig,
    pageBack: () => {
      if (overlay?.kind !== 'config') return;
      const pages = overlay.pages.slice(0, -1);
      leave(() => replace({ kind: 'config', pages }));
    },
    replace,
    leave,
    switchTab: (go) =>
      leave(() => {
        if (overlay?.kind === 'config' && overlay.pages.some((p) => p.kind === 'profiles')) replace(null);
        go();
      }),
    registerGuard,
  };
}
