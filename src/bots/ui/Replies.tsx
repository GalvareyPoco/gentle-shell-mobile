import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { appendReply, listReplies } from '../../relay/bots';
import { randomHexId, type RelayClient } from '../../relay/client';
import type { AssignmentReply, BotAssignment } from '../../relay/tools';
import { colors, field, space, touch, type } from '../../theme';
import { Button } from '../../ui/common';
import { textProblem } from '../model';
import { themed, useTheme } from '../../theme/store';

export function Replies({ client, botId, assignment }: { client: RelayClient; botId: string; assignment: BotAssignment }) {
  useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [replies, setReplies] = useState<AssignmentReply[] | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const pending = useRef<{ text: string; id: string } | null>(null);

  const load = async () => {
    setError('');
    try {
      setReplies(await listReplies(client, botId, assignment.id));
    } catch (e) {
      setError(t('native.bots.replies_failed', { error: e instanceof Error ? e.message : String(e) }));
    }
  };

  const toggle = () => {
    setOpen(!open);
    if (!open && replies === null) void load();
  };

  const send = async () => {
    const problem = textProblem(text);
    if (problem) return setError(problem);
    if (pending.current?.text !== text) pending.current = { text, id: randomHexId() };
    setSending(true);
    setError('');
    try {
      await appendReply(client, botId, assignment.id, text, pending.current.id);
      pending.current = null;
      setText('');
      await load();
    } catch (e) {
      setError(t('native.bots.reply_failed', { error: e instanceof Error ? e.message : String(e) }));
    }
    setSending(false);
  };

  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('native.bots.replies_to', { text: assignment.text })} accessibilityState={{ expanded: open }} onPress={toggle} hitSlop={4}>
        <Text style={styles.toggle}>{open ? t('native.bots.hide_replies') : replies ? `${t('native.bots.replies')} · ${replies.length}` : t('native.bots.replies')}</Text>
      </Pressable>
      {open ? (
        <View style={styles.thread}>
          {replies === null && !error ? <Text style={styles.muted}>{t('native.bots.reading_replies')}</Text> : null}
          {replies?.length === 0 ? <Text style={styles.muted}>{t('native.bots.no_replies')}</Text> : null}
          {replies?.map((r) => (
            <Text key={r.replyId} style={styles.reply}>
              {r.text}
            </Text>
          ))}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <View style={styles.row}>
            <TextInput
              value={text}
              onChangeText={setText}
              accessibilityLabel={t('native.bots.reply')}
              placeholder={t('native.bots.add_to')}
              style={styles.input}
              placeholderTextColor={colors.faint}
              selectionColor={colors.accent}
            />
            <Button label={sending ? '…' : t('session.composer.send')} accessibilityLabel={t('native.bots.send_reply')} disabled={sending || !text.trim()} onPress={() => void send()} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: space.gutter },
  toggle: { color: colors.accent, fontSize: type.tab, fontWeight: '600' },
  thread: { gap: space.gutter, paddingLeft: space.gap, borderLeftWidth: 2, borderLeftColor: colors.border },
  reply: { color: colors.fg, fontSize: type.tab, lineHeight: type.tab * 1.5 },
  muted: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  input: { ...field(), flex: 1, minHeight: touch, color: colors.fg, fontSize: type.tab },
}));
