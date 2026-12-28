import { useT } from '../i18n';
import { BottomSheet } from '../ui/BottomSheet';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { OptionRow } from '../ui/OptionRow';

export interface ShellMenuSheetProps {
  onSessions?: () => void;
  onProfiles?: () => void;
  onProviders(): void;
  onSettings(): void;
  onUsage(): void;
  onOpenPage(): void;
  onAbout(): void;
  onClose(): void;
}

export function ShellMenuSheet({ onSessions, onProfiles, onProviders, onSettings, onUsage, onOpenPage, onAbout, onClose }: ShellMenuSheetProps) {
  const t = useT();
  return (
    <BottomSheet title={t('native.shell.menu')} onClose={onClose}>
      {onSessions ? <OptionRow icon="history" label={t('palette.commands.sessions')} detail={t('native.menu.sessions_why')} onPress={onSessions} /> : null}
      {onProfiles ? <OptionRow icon="layers" label={t('palette.commands.profiles')} detail={t('palette.commands.profiles_why')} onPress={onProfiles} /> : null}
      <OptionRow icon="key-round" label={t('palette.commands.providers')} detail={t('palette.commands.providers_why')} onPress={onProviders} />
      <OptionRow icon="settings" label={t('palette.commands.settings')} detail={t('native.menu.settings_why')} onPress={onSettings} />
      <OptionRow icon="gauge" label={t('palette.commands.usage')} detail={t('palette.commands.usage_why')} onPress={onUsage} />
      <OptionRow icon="globe" label={t('native.browser.open_page')} detail={t('native.browser.open_page_why')} onPress={onOpenPage} />
      <OptionRow icon="info" label={t('settings.nav.about')} detail={t('native.menu.about_why')} onPress={onAbout} />
    </BottomSheet>
  );
}

export function AddMachineSheet({ onScan, onAddress, onClose }: { onScan(): void; onAddress(): void; onClose(): void }) {
  const t = useT();
  return (
    <BottomSheet title={t('workspace.machines.add')} onClose={onClose}>
      <OptionRow icon="scan-qr-code" label={t('native.discovery.scan_qr')} detail={t('native.discovery.scan_qr_why')} onPress={onScan} />
      <OptionRow icon="globe" label={t('native.discovery.enter_address')} detail={t('native.discovery.enter_address_why')} onPress={onAddress} />
    </BottomSheet>
  );
}

export interface TabMenuSheetProps {
  title: string;
  machine: string;
  onLeave(): void;
  onCloseOthers(): void;
  onEnd(): void;
  onClose(): void;
}

export function TabMenuSheet({ title, machine, onLeave, onCloseOthers, onEnd, onClose }: TabMenuSheetProps) {
  const t = useT();
  return (
    <BottomSheet title={title} label={t('native.tabs.menu')} onClose={onClose}>
      <OptionRow icon="unlink" label={t('workspace.tabs.leave_running')} detail={t('native.tabs.leave_running_why')} onPress={onLeave} />
      <OptionRow icon="x" label={t('native.tabs.close_others')} detail={t('native.tabs.close_others_why')} onPress={onCloseOthers} />
      <OptionRow icon="circle-x" label={t('workspace.remote_close.end', machine)} detail={t('native.tabs.end_why')} danger onPress={onEnd} />
    </BottomSheet>
  );
}

export function EndSessionSheet({ title, machine, error, onConfirm, onCancel }: { title: string; machine: string; error?: string; onConfirm(): void; onCancel(): void }) {
  const t = useT();
  return (
    <ConfirmSheet
      title={t('workspace.remote_close.title', title)}
      body={t('workspace.machines.session_end', { title, machine })}
      confirm={t('workspace.remote_close.end', machine)}
      error={error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
