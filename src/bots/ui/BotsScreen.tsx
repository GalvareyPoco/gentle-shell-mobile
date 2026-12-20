import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { listBots } from '../../relay/bots';
import type { RelayClient } from '../../relay/client';
import { colors, radius, space, touch, type } from '../../theme';
import { Button, styles as common } from '../../ui/common';
import { Icon } from '../../ui/Icon';
import { MachineGate } from '../../ui/MachineGate';
import { Spinner } from '../../ui/motion';
import { useAsync } from '../../ui/useAsync';
import { NewBotForm } from './NewBotForm';
import { themed, useTheme } from '../../theme/store';

export function BotsScreen({ machineId, onOpenBot }: { machineId: string; onOpenBot(botId: string): void }) {
  useTheme();
  const t = useT();
  return (
    <MachineGate machineId={machineId} needs="botDefinitions" unavailable={t('bots.note.unavailable')} icon="agents">
      {(client, name) => <BotList machineId={machineId} client={client} machineName={name} onOpenBot={onOpenBot} />}
    </MachineGate>
  );
}

function BotList({ machineId, client, machineName, onOpenBot }: { machineId: string; client: RelayClient; machineName: string; onOpenBot(botId: string): void }) {
  useTheme();
  const t = useT();
  const bots = useAsync(() => listBots(client), [client]);
  const [creating, setCreating] = useState(false);

  if (creating) {
    return (
      <NewBotForm
        machineId={machineId}
        botFolders={(bots.data ?? []).map((b) => b.cwd)}
        client={client}
        machineName={machineName}
        onCancel={() => setCreating(false)}
        onCreated={(bot) => {
          setCreating(false);
          bots.reload();
          onOpenBot(bot.id);
        }}
      />
    );
  }

  return (
    <ScrollView style={common.screen} contentContainerStyle={styles.content}>
      <Button kind="primary" label={t('bots.new')} onPress={() => setCreating(true)} />
      {bots.error ? (
        <View style={styles.status}>
          <Text accessibilityRole="alert" style={styles.error}>
            {t('bots.list_failed')}
          </Text>
          <Button label={t('bots.reload')} onPress={bots.reload} />
        </View>
      ) : !bots.data ? (
        <View style={styles.status}>
          <Spinner color={colors.muted} size={14} />
          <Text style={styles.muted}>{t('bots.loading')}</Text>
        </View>
      ) : bots.data.length === 0 ? (
        <Text style={styles.muted}>{t('native.bots.none')}</Text>
      ) : (
        <View style={styles.list}>
          <Text style={common.eyebrow}>{t('bots.on_machine', machineName)}</Text>
          {bots.data.map((bot) => (
            <Pressable
              key={bot.id}
              accessibilityRole="button"
              accessibilityLabel={`${bot.name}, ${bot.cwd}`}
              onPress={() => onOpenBot(bot.id)}
              style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceHover }]}
            >
              <Icon name="agents" color={colors.accent} size={18} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {bot.name}
                </Text>
                <Text style={styles.cwd} numberOfLines={1} ellipsizeMode="head">
                  {bot.cwd}
                </Text>
              </View>
              <Icon name="chev" color={colors.faint} size={14} />
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { padding: space.gap, gap: space.section },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.gap, flexWrap: 'wrap' },
  list: { gap: space.gutter },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.inset,
    minHeight: touch + 8,
    padding: space.inset,
    borderRadius: radius.row,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  name: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  cwd: { color: colors.muted, fontFamily: type.monoFamily, fontSize: type.tab },
  muted: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
}));
