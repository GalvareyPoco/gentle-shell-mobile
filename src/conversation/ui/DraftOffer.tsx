import { useCallback, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { card, colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Button } from '../../ui/common';
import { NEW_CHAT, type ChatWorks } from '../chatWork';
import type { PickedImage } from './images';

const PREVIEW_LINES = 2;

export function DraftOffer({ chats, sending = false }: { chats: ChatWorks<PickedImage>; sending?: boolean }) {
  const key = useSyncExternalStore(chats.onClosed, chats.firstClosed);
  return key === null ? null : <Offer key={key} chats={chats} draft={key} sending={sending} />;
}

function Offer({ chats, draft, sending }: { chats: ChatWorks<PickedImage>; draft: string; sending: boolean }) {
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
  const title = chats.titleOf(draft);
  return (
    <View testID="draft-offer" accessibilityLiveRegion="polite" style={styles.offer}>
      <Text style={styles.title} numberOfLines={1}>
        {title ? t('native.drafts.of', { title }) : t('native.drafts.of_closed')}
      </Text>
      <Text style={styles.text} numberOfLines={PREVIEW_LINES}>
        {text}
      </Text>
      {why ? <Text style={styles.why}>{why}</Text> : null}
      {taken ? <Text style={styles.why}>{t('native.drafts.taken')}</Text> : null}
      <View style={styles.actions}>
        <Button small label={t('native.drafts.restore')} disabled={taken || sending} onPress={() => chats.restore(draft)} />
        <Button small kind="ghost" label={t('native.drafts.discard')} onPress={() => orphan.clear()} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  offer: { ...card(), gap: 4, padding: space.inset },
  title: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
  text: { color: colors.muted, fontSize: type.tab },
  why: { color: colors.warning, fontSize: type.tab },
  actions: { flexDirection: 'row', gap: space.gap, paddingTop: 4 },
}));
