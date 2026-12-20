import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { setDaily } from '../../relay/bots';
import type { RelayClient } from '../../relay/client';
import type { DailyAnswer, DailyRule } from '../../relay/tools';
import { alpha, colors, field, radius, space, touch, type } from '../../theme';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/common';
import { WEEK, dailySummary, dayName, scheduleToSend, shownTime, textProblem, utcOffset } from '../model';
import { themed, useTheme } from '../../theme/store';

export interface DailySheetProps {
  client: RelayClient;
  botId: string;
  answer: DailyAnswer;
  onSaved(answer: DailyAnswer): void;
  onClose(): void;
}

export function DailySheet({ client, botId, answer, onSaved, onClose }: DailySheetProps) {
  useTheme();
  const t = useT();
  const rule = answer.daily;
  const clocked = !!answer.clock;
  const [text, setText] = useState(rule?.text ?? '');
  const [time, setTime] = useState(shownTime(rule));
  const [days, setDays] = useState<number[]>(rule?.days ?? [0, 1, 2, 3, 4, 5, 6]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const schedule = scheduleToSend({ clocked, from: rule, time, days });
  const problem = textProblem(text) ?? (schedule === null ? t('native.bots.choose_time') : null);

  const put = async (daily: DailyRule | null) => {
    setBusy(true);
    setError('');
    try {
      onSaved(await setDaily(client, botId, daily));
    } catch (e) {
      setError(t('bots.daily.refused', e instanceof Error ? e.message : String(e)));
      setBusy(false);
    }
  };

  const save = () => {
    if (problem) return setError(problem);
    void put({ workKey: rule?.workKey ?? 'daily', text, ...schedule });
  };

  const toggleDay = (day: number) => setDays((d) => (d.includes(day) ? d.filter((x) => x !== day) : [...d, day]));

  return (
    <BottomSheet title={t('bots.daily.title')} onClose={onClose}>
      <Text style={styles.state}>{rule ? `${t('bots.daily.on')} ${dailySummary(rule)}` : t('bots.daily.off')}</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        accessibilityLabel={t('native.bots.daily_text')}
        placeholder={t('bots.daily.placeholder')}
        multiline
        style={[styles.input, styles.area]}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      {clocked ? (
        <>
          <Text style={styles.muted}>{t('bots.daily.clock', { time: answer.clock!.time, offset: utcOffset(answer.clock!.utcOffsetMinutes) })}</Text>
          <TextInput
            value={time}
            onChangeText={setTime}
            accessibilityLabel={t('bots.daily.time')}
            placeholder="HH:MM"
            keyboardType="numbers-and-punctuation"
            style={styles.input}
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
          />
          {(
            <View style={styles.days}>
              {WEEK.map((day) => {
                const on = days.includes(day);
                return (
                  <Pressable
                    key={day}
                    accessibilityRole="checkbox"
                    accessibilityLabel={dayName(day)}
                    accessibilityState={{ checked: on }}
                    onPress={() => toggleDay(day)}
                    style={[styles.day, on && styles.dayOn]}
                  >
                    <Text style={[styles.dayText, on && { color: colors.fg }]}>{dayName(day)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      ) : (
        <Text style={styles.muted}>{t('bots.daily.hint')}</Text>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Button kind="primary" label={t('bots.daily.save')} disabled={busy} onPress={save} />
      {rule ? <Button kind="ghost" label={t('bots.daily.turn_off')} disabled={busy} onPress={() => void put(null)} /> : null}
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  state: { color: colors.fg, fontSize: type.tab },
  muted: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
  input: { ...field(), minHeight: touch, color: colors.fg, fontSize: type.body },
  area: { minHeight: 80, paddingTop: space.gap, textAlignVertical: 'top' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gutter },
  day: { minWidth: 44, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  dayOn: { backgroundColor: alpha(colors.accent, 0.18), borderColor: alpha(colors.accent, 0.45) },
  dayText: { color: colors.muted, fontSize: type.tab, fontWeight: '600' },
}));
