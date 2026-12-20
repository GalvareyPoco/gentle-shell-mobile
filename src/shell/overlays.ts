import { useCallback, useRef, useState } from 'react';

import type { LeaveGuard } from '../profiles/ProfilesEditor';
import type { PaletteCategory } from './palette';
import type { ScreenRoute } from './routes';
import type { ConfigPage } from './ShellOverlays';

export type Overlay =
  | { kind: 'palette'; category?: PaletteCategory }
  /** The title bar's workspace menu on a wide window (WorkspaceMenu.tsx). */
  | { kind: 'workspaces' }
  /** The title bar's layout menu on a wide window (LayoutMenu.tsx). */
  | { kind: 'layout' }
  | { kind: 'notices' }
  | { kind: 'menu' }
  | { kind: 'addMachine' }
  | { kind: 'pages' }
  | { kind: 'sessions' }
  | { kind: 'usage' }
  | { kind: 'providers' }
  /** Profiles and Settings (ShellOverlays `ConfigOverlay`): the pages walked, the shown one last. */
  | { kind: 'config'; pages: ConfigPage[] }
  | { kind: 'tab'; key: string }
  | { kind: 'end'; key: string; error?: string }
  | { kind: 'rename'; machineId: string }
  | { kind: 'remove'; machineId: string };

/** The configuration overlay's page a route names (Settings' pages, Profiles, Providers on a machine), or null for a stack screen. */
export function configPage(route: ScreenRoute): ConfigPage | null {
  if (route.name === 'SettingsPage') return { kind: 'page', page: route.page };
  if (route.name === 'Profiles') return { kind: 'profiles', machineId: route.machineId, sessionId: route.sessionId };
  if (route.name === 'Providers') return { kind: 'providers', machineId: route.machineId };
  return null;
}

export interface Overlays {
  overlay: Overlay | null;
  /** Another overlay (null: none), once the guard lets it. */
  open(next: Overlay | null): void;
  close(): void;
  /** The configuration overlay on `page` alone, once the guard lets it. */
  openConfig(page: ConfigPage): void;
  /** The configuration overlay a page back (Back over a page it walked to), once the guard lets it. */
  pageBack(): void;
  /** Another overlay without asking the guard. */
  replace(next: Overlay | null): void;
  /** `go` once the guard lets it (at once without one). */
  leave(go: () => void): void;
  /** Another tab shown or closed: Profiles, bound to the tab it was opened from, closes with it, once the guard lets it. */
  switchTab(go: () => void): void;
  /** The shown Profiles editor's guard (null when it goes). */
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
