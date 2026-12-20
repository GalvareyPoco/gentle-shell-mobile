import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import type { Machine } from '../machines/store';
import { useFleet } from '../state/FleetContext';
import { colors, field, space, type } from '../theme';
import { BottomSheet } from './BottomSheet';
import { Button } from './common';
import { ConfirmSheet } from './ConfirmSheet';
import { themed, useTheme } from '../theme/store';

export function RenameMachineSheet({ machine, onClose }: { machine: Machine; onClose(): void }) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const [name, setName] = useState(machine.name);
  const [error, setError] = useState('');
  const save = async () => {
    try {
      await fleet.store.rename(machine.id, name);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <BottomSheet title={t('native.machines.rename_named', { name: machine.name })} onClose={onClose}>
      <TextInput
        value={name}
        onChangeText={setName}
        autoFocus
        onSubmitEditing={() => void save()}
        accessibilityLabel={t('native.machines.name')}
        style={styles.input}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button kind="primary" label={t('files.viewer.save')} onPress={() => void save()} />
        <Button kind="ghost" label={t('session.dialogs.cancel')} onPress={onClose} />
      </View>
    </BottomSheet>
  );
}

export function RemoveMachineSheet({ machine, via, onClose }: { machine: Machine; via: string | null; onClose(): void }) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const imported = machine.via !== undefined;
  const remove = async () => {
    setBusy(true);
    try {
      await fleet.store.remove(machine.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <ConfirmSheet
      title={t('native.machines.remove_title', { name: machine.name })}
      body={
        // A paired machine keeps listing this phone: only its owner revokes it there.
        machine.kind === 'paired'
          ? t('native.pairing.forget_body', { name: machine.name })
          : imported
            ? t('native.machines.remove_imported', { host: via ?? t('native.machines.its_host') })
            : t('native.machines.remove_body')
      }
      confirm={t('session.composer.remove')}
      busy={busy}
      error={error}
      onConfirm={() => void remove()}
      onCancel={onClose}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  input: { ...field(), minHeight: 40, color: colors.fg, fontSize: type.body },
  error: { color: colors.danger, fontSize: type.tab },
  actions: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
}));
