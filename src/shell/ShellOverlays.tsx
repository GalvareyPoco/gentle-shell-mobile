import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import { AgentsDock } from '../agents/AgentsDock';
import type { ConversationRelay } from '../conversation/relayPort';
import { useDesktopLink } from '../controls/useDesktopLink';
import { useT, type Translate } from '../i18n';
import { ProfilesScreen } from '../profiles/ProfilesScreen';
import { ProvidersScreen } from '../providers/ProvidersScreen';
import { SettingsPageScreen, SettingsScreen } from '../screens/SettingsScreen';
import { categoryOf, type SettingsPageId } from '../screens/settingsPages';
import { SessionsSheet } from '../sessions/SessionsSheet';
import { useTheme } from '../theme/store';
import { Button } from '../ui/common';
import type { IcoName } from '../ui/Lucide';
import { OverlayScreen } from '../ui/OverlayScreen';
import { UsageSheet } from '../usage/UsageSheet';
import type { ScreenRoute } from './routes';

interface Shown {
  relay: ConversationRelay;
  session: string;
  cwd: string;
  machine: string;
  top: number;
  bottom: number;
  onClose(): void;
}

export function AgentsPanel({ relay, session }: { relay: ConversationRelay; session: string }) {
  const link = useDesktopLink(relay, session);
  return <AgentsDock link={link} />;
}

export function UsageOverlay({ relay, session, top, bottom, onClose }: Omit<Shown, 'cwd' | 'machine'>) {
  const link = useDesktopLink(relay, session);
  return <UsageSheet link={link} top={top} bottom={bottom} onClose={onClose} />;
}

export function ProvidersOverlay({ machineId, top, bottom, onClose }: { machineId?: string; top: number; bottom: number; onClose(): void }) {
  useTheme();
  const t = useT();
  return (
    <OverlayScreen icon="key-round" title={t('providers.title')} top={top} bottom={bottom} onClose={onClose}>
      <ProvidersScreen machineId={machineId} />
    </OverlayScreen>
  );
}

export type ConfigPage =
  | { kind: 'list' }
  | { kind: 'page'; page: SettingsPageId }
  | { kind: 'profiles'; machineId?: string; sessionId?: string }
  | { kind: 'providers'; machineId?: string };

const ICONS: Record<ConfigPage['kind'], IcoName> = { list: 'settings', page: 'settings', profiles: 'layers', providers: 'key-round' };

function titleOf(page: ConfigPage, t: Translate): string {
  if (page.kind === 'list') return t('palette.commands.settings');
  if (page.kind === 'page') return categoryOf(page.page).label;
  if (page.kind === 'profiles') return t('settings.models.profiles');
  return t('providers.title');
}

export interface ConfigOverlayProps {
  pages: readonly ConfigPage[];
  demo: boolean;
  top: number;
  bottom: number;
  onClose(): void;
  onBack(): boolean;
  onLink(route: ScreenRoute): void;
}

export function ConfigOverlay({ pages, demo, top, bottom, onClose, onBack, onLink }: ConfigOverlayProps) {
  useTheme();
  const t = useT();
  const shown = pages[pages.length - 1];
  const before = pages.length > 1 ? pages[pages.length - 2] : null;
  // Back is the shell's rule here (a page back, then close), taken before `OverlayScreen`'s own
  // close.
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => back.current());
    return () => sub.remove();
  }, []);
  const toolbar = before ? <Button small label={t('native.settings.back_to', { title: titleOf(before, t) })} onPress={() => void onBack()} /> : undefined;
  return (
    <OverlayScreen icon={ICONS[shown.kind]} title={titleOf(shown, t)} top={top} bottom={bottom} onClose={onClose} toolbar={toolbar}>
      {shown.kind === 'list' ? (
        <SettingsScreen key={pages.length} onOpen={(page) => onLink({ name: 'SettingsPage', page })} />
      ) : shown.kind === 'page' ? (
        <SettingsPageScreen key={pages.length} page={shown.page} demo={demo} onOpen={onLink} onBack={onClose} />
      ) : shown.kind === 'profiles' ? (
        <ProfilesScreen key={pages.length} machineId={shown.machineId} sessionId={shown.sessionId} />
      ) : (
        <ProvidersScreen key={pages.length} machineId={shown.machineId} />
      )}
    </OverlayScreen>
  );
}

export function SessionsOverlay({ relay, session, cwd, machine, top, bottom, onClose }: Shown) {
  const link = useDesktopLink(relay, session);
  return <SessionsSheet link={link} cwd={cwd} machine={machine} top={top} bottom={bottom} onClose={onClose} />;
}
