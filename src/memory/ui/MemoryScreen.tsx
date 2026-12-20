import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { Markdown } from '../../markdown/Markdown';
import type { RelayClient } from '../../relay/client';
import { card, colors, field, radius, space, touch, type } from '../../theme';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button, styles as common } from '../../ui/common';
import { Icon } from '../../ui/Icon';
import { MachineGate } from '../../ui/MachineGate';
import { Spinner } from '../../ui/motion';
import { RECENT_PAGE, engramBody, parseCurrentProject, parseObservation, parseObservations, parseProjects, readFor, type Observation, type ProjectSummary } from '../engram';
import { themed, useTheme } from '../../theme/store';

export function MemoryScreen({ machineId, cwd }: { machineId: string; cwd?: string }) {
  useTheme();
  const t = useT();
  return (
    <MachineGate machineId={machineId} needs="engram" unavailable={t('native.memory.unavailable')} icon="brain">
      {(client) => <MemoryView client={client} cwd={cwd} />}
    </MachineGate>
  );
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function MemoryView({ client, cwd }: { client: RelayClient; cwd?: string }) {
  useTheme();
  const t = useT();
  const read = useCallback(async (r: Parameters<RelayClient['engram']>[0]) => engramBody(await client.engram(r)), [client]);
  const [project, setProject] = useState<string | null | undefined>(undefined);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState('');
  const [shown, setShown] = useState(RECENT_PAGE);
  const request = useMemo(() => (project === undefined ? null : { project, asked, shown }), [project, asked, shown]);
  const [listed, setListed] = useState<{ request: object | null; items: Observation[]; more: boolean; error: string }>({ request: null, items: [], more: false, error: '' });
  const [setupError, setSetupError] = useState('');
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<Observation | null>(null);
  const [openError, setOpenError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (cwd) {
          const current = parseCurrentProject(await read({ kind: 'project', cwd }));
          if (live) setProject(current);
        } else {
          const list = parseProjects(await read({ kind: 'projects' }));
          if (live) {
            setProjects(list);
            setProject(null);
          }
        }
      } catch (e) {
        if (live) {
          setSetupError(message(e));
          setProject(null);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [read, cwd]);

  useEffect(() => {
    if (!request) return;
    let live = true;
    const { project: scope, asked: query, shown: count } = request;
    read(readFor({ query, project: scope, shown: count }))
      .then((body) => {
        if (!live) return;
        const found = parseObservations(body);
        const recent = !query.trim();
        setListed({ request, items: recent ? found.slice(0, count) : found, more: recent && found.length > count, error: '' });
      })
      .catch((e) => {
        if (!live) return;
        const none = scope !== null && /not found/i.test(message(e));
        setListed({ request, items: [], more: false, error: none ? '' : message(e) });
      });
    return () => {
      live = false;
    };
  }, [read, request]);

  const current = listed.request !== null && listed.request === request;
  const items = current ? listed.items : null;
  const more = current && listed.more;
  const error = setupError || (current ? listed.error : '');

  const pick = async () => {
    setPicking(true);
    if (projects === null) {
      try {
        setProjects(parseProjects(await read({ kind: 'projects' })));
      } catch (e) {
        setSetupError(message(e));
      }
    }
  };

  const show = async (o: Observation) => {
    setOpen(o);
    setOpenError('');
    try {
      const whole = parseObservation(await read({ kind: 'observation', id: o.id }));
      if (whole) setOpen(whole);
    } catch (e) {
      setOpenError(message(e));
    }
  };

  if (open) {
    return (
      <ScrollView style={common.screen} contentContainerStyle={styles.pad}>
        <Button kind="ghost" label={t('native.memory.back')} onPress={() => setOpen(null)} />
        <Text style={styles.title}>{open.title || t('native.memory.untitled')}</Text>
        <Text style={styles.meta}>{[open.type, open.project, open.scope, open.topicKey, open.updatedAt || open.createdAt].filter(Boolean).join(' · ')}</Text>
        {openError ? <Text style={styles.error}>{t('native.memory.read_whole_failed', { error: openError })}</Text> : null}
        <Markdown text={open.content} />
      </ScrollView>
    );
  }

  return (
    <View style={common.screen}>
      <View style={styles.head}>
        <View style={styles.searchRow}>
          <TextInput
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              if (!text.trim() && asked) setAsked('');
            }}
            onSubmitEditing={() => setAsked(query)}
            accessibilityLabel={t('native.memory.search')}
            placeholder={t('native.memory.search')}
            returnKeyType="search"
            autoCapitalize="none"
            style={styles.field}
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('native.memory.project_named', { project: project ?? t('memory.scope.all_projects') })}
          onPress={() => void pick()}
          style={({ pressed }) => [styles.project, pressed && { backgroundColor: colors.surfaceHover }]}
        >
          <Icon name="brain" color={colors.accent} size={14} />
          <Text style={styles.projectText} numberOfLines={1}>
            {project ?? t('memory.scope.all_projects')}
          </Text>
          <Icon name="down" color={colors.faint} size={12} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.pad}>
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>{t('native.memory.read_failed', { error })}</Text>
        ) : items === null ? (
          <View style={styles.row}>
            <Spinner color={colors.muted} size={14} />
            <Text style={styles.meta}>{t('native.memory.reading')}</Text>
          </View>
        ) : items.length === 0 ? (
          <Text style={styles.meta}>{asked.trim() ? t('native.memory.no_match') : t('native.memory.none')}</Text>
        ) : (
          items.map((o) => (
            <Pressable
              key={o.id}
              accessibilityRole="button"
              accessibilityLabel={`${o.title || t('native.memory.untitled')}, ${o.type || t('native.memory.memory')}`}
              onPress={() => void show(o)}
              style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceHover }]}
            >
              <Text style={styles.itemTitle} numberOfLines={2}>
                {o.title || t('native.memory.untitled')}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {[o.type, project === null ? o.project : null, o.createdAt.slice(0, 10)].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
          ))
        )}
        {more ? <Button kind="ghost" label={t('session.view.show_more')} onPress={() => setShown((n) => n + RECENT_PAGE)} /> : null}
      </ScrollView>
      {picking ? (
        <BottomSheet title={t('session.details.project')} onClose={() => setPicking(false)}>
          {[{ name: null as string | null, memories: -1 }, ...(projects ?? [])].map((p) => (
            <Pressable
              key={p.name ?? '*'}
              accessibilityRole="radio"
              accessibilityLabel={p.name === null ? t('memory.scope.all_projects') : `${p.name}, ${t.n('native.memory.count', p.memories)}`}
              accessibilityState={{ checked: p.name === project }}
              onPress={() => {
                setPicking(false);
                setShown(RECENT_PAGE);
                setProject(p.name);
              }}
              style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surfaceHover }]}
            >
              <Text style={styles.itemTitle}>{p.name ?? t('memory.scope.all_projects')}</Text>
              {p.memories >= 0 ? <Text style={styles.meta}>{String(p.memories)}</Text> : null}
            </Pressable>
          ))}
          {projects === null ? <Text style={styles.meta}>{t('native.memory.reading_projects')}</Text> : null}
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { gap: space.gap, padding: space.gap, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  searchRow: { flexDirection: 'row', gap: space.gap },
  field: { ...field(), flex: 1, height: 40, color: colors.fg, fontSize: type.body },
  project: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, alignSelf: 'flex-start', height: 32, paddingHorizontal: space.inset, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border },
  projectText: { color: colors.fg, fontSize: type.tab, fontWeight: '600', maxWidth: 220 },
  pad: { padding: space.gap, gap: space.gutter },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  item: { ...card(), gap: 2, minHeight: touch, justifyContent: 'center', paddingHorizontal: space.inset, paddingVertical: space.gap },
  itemTitle: { color: colors.fg, fontSize: type.body },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch, paddingHorizontal: space.inset, borderRadius: radius.row },
  title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
}));
