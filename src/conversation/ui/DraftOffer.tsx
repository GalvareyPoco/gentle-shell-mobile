import { useCallback, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import type { MachineView } from '../../machines/fleet';
import { folderName, normalizeFolder } from '../../shell/sidebar';
import type { Folder } from '../../state/destination';
import { card, colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Button } from '../../ui/common';
import { NEW_CHAT, type ChatWorks } from '../chatWork';
import type { PickedImage } from './images';

const PREVIEW_LINES = 2;

interface DraftOfferProps {
  chats: ChatWorks<PickedImage>;
  to: Folder | null;
  machines: readonly MachineView[];
}

export function DraftOffer({ chats, to, machines }: DraftOfferProps) {
  const key = useSyncExternalStore(chats.onClosed, chats.firstClosed);
  return key === null ? null : <Offer key={key} chats={chats} draft={key} to={to} machines={machines} />;
}

function Offer({ chats, draft, to, machines }: DraftOfferProps & { draft: string }) {
  useTheme();
  const t = useT();
  const field = chats.chat(NEW_CHAT);
  const orphan = chats.chat(draft);
  const text = useSyncExternalStore(orphan.subscribe, () => orphan.draft?.text ?? '');
  const why = useSyncExternalStore(orphan.subscribe, () => orphan.why);
  const taken = useSyncExternalStore(
    field.subscribe,
    useCallback(() => !!field.draft?.text.trim() || field.attached, [field]),
  );
  const free = useSyncExternalStore(field.subscribe, () => field.free);
  const { title, cwd, machine: home } = chats.sourceOf(draft);
  const from = machines.find(({ machine }) => `${machine.host}:${machine.port}` === home)?.machine;
  const target = to && machines.find(({ machine }) => machine.id === to.machineId)?.machine;
  const named = (folder: string | undefined, machine: string | undefined) => [folder, machines.length > 1 && machine].filter(Boolean).join(' · ');
  const source = named(cwd && folderName(cwd), from?.name);
  const elsewhere = !!to && (from?.id !== to.machineId || (!!cwd && normalizeFolder(cwd) !== to.root));
  return (
    <View testID="draft-offer" accessibilityLiveRegion="polite" style={styles.offer}>
      <Text style={styles.title} numberOfLines={1}>
        {title ? t('native.drafts.of', { title }) : t('native.drafts.of_closed')}
      </Text>
      {source ? (
        <Text style={styles.from} numberOfLines={1}>
          {t('native.drafts.from', { place: source })}
        </Text>
      ) : null}
      <Text style={styles.text} numberOfLines={PREVIEW_LINES}>
        {text}
      </Text>
      {why ? <Text style={styles.why}>{why}</Text> : null}
      {elsewhere ? <Text style={styles.why}>{t('native.drafts.goes_to', { place: named(to.name, target?.name) })}</Text> : null}
      {taken ? <Text style={styles.why}>{t('native.drafts.taken')}</Text> : null}
      <View style={styles.actions}>
        <Button small label={t('native.drafts.restore')} disabled={!free} onPress={() => chats.restore(draft)} />
        <Button small kind="ghost" label={t('native.drafts.discard')} onPress={() => orphan.clear()} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  offer: { ...card(), gap: 4, padding: space.inset },
  title: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
  from: { color: colors.faint, fontSize: type.meta },
  text: { color: colors.muted, fontSize: type.tab },
  why: { color: colors.warning, fontSize: type.tab },
  actions: { flexDirection: 'row', gap: space.gap, paddingTop: 4 },
}));
