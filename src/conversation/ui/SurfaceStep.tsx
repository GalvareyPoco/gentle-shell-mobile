import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Surface } from '../../genui/Surface';
import type { SurfaceSendState } from '../../genui/ui/parts';
import { card, colors } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { genuiRow, type SurfaceEntry, type SurfaceSends } from '../surfaces';
import type { ToolItem } from '../types';
import { themed, useTheme } from '../../theme/store';
import { HidesChatContext } from './hooks';

export class SurfaceBoard {
  private byAnchor = new Map<string, SurfaceEntry>();
  private readonly listeners = new Set<() => void>();

  at = (key: string): SurfaceEntry | undefined => this.byAnchor.get(key);

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  set(entries: readonly SurfaceEntry[]): void {
    const next = new Map<string, SurfaceEntry>();
    let changed = entries.length !== this.byAnchor.size;
    for (const entry of entries) {
      const known = this.byAnchor.get(entry.anchor);
      const same = known && known.id === entry.id && known.details === entry.details;
      next.set(entry.anchor, same ? known : entry);
      if (!same) changed = true;
    }
    if (!changed) return;
    this.byAnchor = next;
    for (const listener of [...this.listeners]) listener();
  }
}

export interface SurfacesValue {
  board: SurfaceBoard;
  sends: SurfaceSends;
  ask?: (text: string) => void;
}

export const SurfacesContext = createContext<SurfacesValue | null>(null);

const NEVER = () => () => undefined;
const NONE = () => undefined;

export function useSurfaceAt(key: string): SurfaceEntry | undefined {
  const value = useContext(SurfacesContext);
  return useSyncExternalStore(value ? value.board.subscribe : NEVER, value ? () => value.board.at(key) : NONE);
}

const IDLE: SurfaceSendState = { state: 'idle' };

export function SurfaceStep({ entry }: { entry: SurfaceEntry }) {
  useTheme();
  const value = useContext(SurfacesContext);
  const sends = value?.sends;
  const status = useSyncExternalStore(sends ? sends.subscribe : NEVER, sends ? () => sends.status(entry.id) : NONE);
  const hide = useContext(HidesChatContext);
  const shows = useRef<() => void>(undefined);
  const onFull = useCallback(
    (full: boolean) => {
      shows.current?.();
      shows.current = full ? hide() : undefined;
    },
    [hide],
  );
  return (
    <Surface
      onFull={onFull}
      surface={entry.details}
      onEvent={entry.closed || !sends ? undefined : sends.send}
      status={status ?? IDLE}
      onRetry={sends ? () => void sends.retry(entry.id) : undefined}
      onAsk={value?.ask}
    />
  );
}

export function GenUiCallRow({ item, home }: { item: ToolItem; home: SurfaceEntry | undefined }) {
  useTheme();
  const row = genuiRow(item, home ? [home] : []);
  if (!row) return null;
  if (row.kind === 'failed') {
    return (
      <View style={[styles.card, { borderColor: `${colors.danger}59` }]}>
        <View style={styles.line}>
          <Glyph name="activity" color={colors.danger} size={14} />
          <Text numberOfLines={1} style={styles.title}>
            {row.title}
          </Text>
        </View>
        <Text style={styles.error}>{row.text}</Text>
      </View>
    );
  }
  const drawing = row.kind === 'drawing';
  return (
    <View style={[styles.card, styles.line, !drawing && styles.superseded]}>
      <Glyph name="activity" color={drawing ? colors.info : colors.faint} size={14} />
      <Text numberOfLines={1} style={styles.title}>
        {row.title}
      </Text>
      <Text numberOfLines={1} style={styles.note}>
        {row.text}
      </Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { ...card() },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  superseded: { opacity: 0.7 },
  title: { flexShrink: 1, color: colors.fg, fontSize: 13, fontWeight: '600' },
  note: { flexShrink: 1, color: colors.muted, fontSize: 12 },
  error: { color: colors.muted, fontFamily: 'monospace', fontSize: 12, paddingHorizontal: 12, paddingBottom: 8 },
}));
