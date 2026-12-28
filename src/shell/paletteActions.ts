import type { Side } from './Drawer';
import type { Shortcut } from './keys';
import type { Overlay } from './overlays';
import type { PaletteAction } from './palette';
import type { ScreenRoute } from './routes';
import type { ConfigPage } from './ShellOverlays';
import type { RightPanel } from './sidePanels';

export interface PaletteHost {
  openSession(machineId: string, sessionId: string, title: string, cwd?: string): void;
  reloadSession(machineId: string, sessionId: string): void;
  newSession(machineId?: string, cwd?: string): void;
  startIn(machineId: string, cwd: string): void;
  openPage(): void;
  openCenter(): void;
  openRoute(route: ScreenRoute): void;
  openConfig(page: ConfigPage): void;
  setOverlay(next: Overlay | null): void;
  switchTab(go: () => void): void;
  closeTab(key: string): void;
  focusMachine(machineId: string): void;
  openRight(panel: RightPanel): void;
}

export interface ShellActions extends PaletteHost {
  activateTab(key: string): void;
  closeOverlay(): void;
  toggleSide(side: Side): void;
  closeAll(): void;
  toggleFloating(): void;
  openTerminal(): void;
  dictate(): void;
}

export interface ShortcutState {
  tabs: readonly string[];
  active: string | null;
  machineId?: string;
  shownLive: boolean;
  cwd?: string;
  docked: boolean;
  overlayOpen: boolean;
  drawerOpen: boolean;
  isFocused?: () => boolean;
}

export function runPaletteAction(action: PaletteAction, host: PaletteHost): void {
  switch (action.kind) {
    case 'session':
      return host.openSession(action.machineId, action.sessionId, action.title, action.cwd);
    case 'reload':
      host.openSession(action.machineId, action.sessionId, action.title, action.cwd);
      return host.reloadSession(action.machineId, action.sessionId);
    case 'machine':
      host.setOverlay(null);
      return host.focusMachine(action.machineId);
    case 'newSession':
      return host.newSession(action.machineId, action.cwd);
    case 'newSessionIn':
      return host.startIn(action.machineId, action.cwd);
    case 'newPage':
      return host.openPage();
    case 'center':
      return host.openCenter();
    case 'closeWorkspace':
      return host.switchTab(() => action.tabs.forEach((key) => host.closeTab(key)));
    case 'open':
      return host.openRoute(action.route);
    case 'overlay':
      if (action.overlay === 'agents') {
        host.setOverlay(null);
        return host.openRight('agents');
      }
      return host.setOverlay({ kind: action.overlay });
    case 'panel':
      host.setOverlay(null);
      return host.openRight(action.panel);
    case 'screen':
      switch (action.screen) {
        case 'Settings':
          return host.openConfig({ kind: 'list' });
        case 'RemoteAccess':
          return host.openConfig({ kind: 'page', page: 'remote-access' });
        case 'ScanMachine':
          return host.openRoute({ name: 'ScanMachine' });
        case 'About':
          return host.openConfig({ kind: 'page', page: 'about' });
        case 'Memory':
          return action.machineId ? host.openRoute({ name: 'Memory', machineId: action.machineId }) : host.setOverlay(null);
        case 'Bots':
          return action.machineId ? host.openRoute({ name: 'Bots', machineId: action.machineId }) : host.setOverlay(null);
      }
      return;
    case 'slash':
      return;
  }
}

export function runShortcut(shortcut: Shortcut, state: ShortcutState, host: ShellActions): void {
  switch (shortcut.kind) {
    case 'palette':
      return host.setOverlay({ kind: 'palette' });
    case 'workspaces':
      return host.setOverlay({ kind: 'palette', category: 'workspaces' });
    case 'newTab':
      return host.newSession(state.machineId, state.cwd);
    case 'closeTab':
      if (state.active) {
        const key = state.active;
        host.switchTab(() => host.closeTab(key));
      }
      return;
    case 'nextTab':
    case 'prevTab': {
      const n = state.tabs.length;
      if (!n) return;
      const at = state.tabs.indexOf(state.active ?? '');
      const next = at < 0 ? 0 : (at + (shortcut.kind === 'nextTab' ? 1 : n - 1)) % n;
      const key = state.tabs[next];
      return host.switchTab(() => host.activateTab(key));
    }
    case 'tab':
    case 'lastTab': {
      const key = shortcut.kind === 'lastTab' ? state.tabs[state.tabs.length - 1] : state.tabs[shortcut.n - 1];
      if (key !== undefined) host.switchTab(() => host.activateTab(key));
      return;
    }
    case 'toggleFiles':
      if (!state.shownLive) return;
      return host.toggleSide('right');
    case 'toggleCompact':
      return host.toggleSide('left');
    case 'terminal':
      if (state.docked) return host.toggleFloating();
      return host.openTerminal();
    case 'sessions':
      if (state.shownLive && state.cwd) host.setOverlay({ kind: 'sessions' });
      return;
    case 'settings':
      return host.openConfig({ kind: 'list' });
    case 'agents':
      if (state.shownLive) runPaletteAction({ kind: 'overlay', overlay: 'agents' }, host);
      return;
    case 'dictate':
      if (state.overlayOpen || state.isFocused?.() === false) return;
      return host.dictate();
    case 'escape':
      if (state.overlayOpen) return host.closeOverlay();
      if (state.drawerOpen) host.closeAll();
      return;
  }
}
