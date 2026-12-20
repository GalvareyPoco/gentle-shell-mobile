import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { t as translate, useT } from '../i18n';
import { linkFailure, LinkNotLiveError, WRITE_LIVE_LIMIT_MS, type DesktopLink } from '../controls/desktopLink';
import { colors, radius, space, type } from '../theme';
import { Button } from '../ui/common';
import { Section } from '../screens/SettingsParts';
import { errorText, StoreWriter, storeProblem, writeOutcome, writeRevisionOf, type ConfigState } from './desktopConfig';
import { Choice, Note, Row, Setting, Switch } from './parts';
import { themed, useTheme } from '../theme/store';

type Rec = Record<string, unknown>;
type Policy = 'on' | 'off';

export interface BackgroundState {
  effective: Policy;
  source: 'project' | 'global' | 'environment' | 'default';
  malformed: boolean;
}

export function parseBackground(data: unknown): BackgroundState {
  const d = (data ?? {}) as Rec;
  if (d.effective !== 'on' && d.effective !== 'off') throw new Error('effective must be on or off');
  if (!['project', 'global', 'environment', 'default'].includes(String(d.source))) throw new Error('unknown source');
  if (typeof d.malformed !== 'boolean') throw new Error('malformed must be true or false');
  return { effective: d.effective, source: d.source as BackgroundState['source'], malformed: d.malformed };
}

export function describeBackground(state: BackgroundState): string {
  const source = {
    project: translate('settings.agents.background.project_file'),
    global: translate('settings.agents.background.global_file'),
    environment: 'GENTLE_PI_BACKGROUND_SUBAGENTS',
    default: translate('settings.agents.background.default'),
  }[state.source];
  const effective = translate(state.effective === 'on' ? 'settings.agents.background.on' : 'settings.agents.background.off');
  return state.malformed ? `${effective} · ${source} (${translate('settings.agents.background.malformed')})` : `${effective} · ${source}`;
}

type BackgroundRead = { kind: 'ok'; state: BackgroundState } | { kind: 'unserved' } | { kind: 'unreadable' };

/** `get_background_subagents`, read and then parsed outside the read's handlers. */
async function readBackgroundState(link: DesktopLink): Promise<BackgroundRead> {
  const read = await link.request('get_background_subagents').then(
    (data) => ({ ok: true as const, data }),
    () => ({ ok: false as const }),
  );
  if (!read.ok) return { kind: 'unserved' };
  try {
    return { kind: 'ok', state: parseBackground(read.data) };
  } catch {
    return { kind: 'unreadable' };
  }
}

type SetAnswer = { kind: 'confirm'; title: string; message: string; token: string; state: BackgroundState } | { kind: 'applied'; changed: boolean; state: BackgroundState };

function parseSetAnswer(data: unknown): SetAnswer {
  const d = (data ?? {}) as Rec;
  const state = parseBackground(d.state);
  if (d.status === 'confirmation_required') {
    const c = (d.confirmation ?? {}) as Rec;
    if (typeof c.token !== 'string' || !c.token) throw new Error('confirmation token must not be empty');
    return { kind: 'confirm', title: String(c.title ?? ''), message: String(c.message ?? ''), token: c.token, state };
  }
  if (d.status === 'applied') return { kind: 'applied', changed: d.changed === true, state };
  throw new Error(`unknown status ${String(d.status)}`);
}

const PERSONA_VALUES = ['gentleman', 'neutral'] as const;
type Persona = (typeof PERSONA_VALUES)[number];

export function GentleAiSection({ link, machine }: { link: DesktopLink; machine: string }) {
  useTheme();
  const t = useT();
  const PERSONAS = PERSONA_VALUES.map((value) => ({ value, label: t(`settings.agents.persona.choice_${value}`) }));
  const [persona, setPersona] = useState<ConfigState | null>(null);
  const [personaPending, setPersonaPending] = useState<Persona | null>(null);
  const [personaNote, setPersonaNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [personaUnserved, setPersonaUnserved] = useState(false);

  const [background, setBackground] = useState<BackgroundState | null>(null);
  const [backgroundUnserved, setBackgroundUnserved] = useState(false);
  const [backgroundUnreadable, setBackgroundUnreadable] = useState(false);
  const [asked, setAsked] = useState<Policy | null>(null);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<{ policy: Policy; title: string; message: string; token: string } | null>(null);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [permission, setPermission] = useState<string | null>(null);
  /** A background change of unknown outcome: no other until the policy is read again. */
  const [backgroundStale, setBackgroundStale] = useState(false);
  const [{ personaRef, personaWriter }] = useState(() => {
    const box: { current: ConfigState | null } = { current: null };
    return { personaRef: box, personaWriter: new StoreWriter<'persona'>(link, () => box.current) };
  });
  const backgroundLock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const isMounted = useCallback(() => mounted.current, []);
  const unreachable = t('native.settings.unreachable', { machine, seconds: Math.round(WRITE_LIVE_LIMIT_MS / 1000) });
  const showPersona = (state: ConfigState | null) => {
    personaRef.current = state;
    setPersona(state);
  };

  const readPersona = useCallback(
    (live: () => boolean = isMounted) =>
      personaWriter.read('persona', (state) => {
        if (!live()) return;
        personaRef.current = state;
        setPersona(state);
      }).then(
        () => undefined,
        (error) => {
          if (live()) setPersonaUnserved(linkFailure(error, link).kind !== 'failed');
        },
      ),
    [link, personaRef, personaWriter, isMounted],
  );
  const readBackground = useCallback(
    (live: () => boolean = isMounted) =>
      readBackgroundState(link).then((read) => {
        if (!live()) return;
        if (read.kind === 'ok') setBackground(read.state);
        else if (read.kind === 'unserved') setBackgroundUnserved(true);
        else setBackgroundUnreadable(true);
      }),
    [link, isMounted],
  );

  useEffect(() => {
    let live = true;
    const alive = () => live;
    void (async () => {
      await readPersona(alive);
      if (!live) return;
      await readBackground(alive);
      if (!live) return;
      await link.request('get_permission_mode').then(
        (data) => {
          if (!live) return;
          const d = (data ?? {}) as Rec;
          setPermission(typeof d.default_mode === 'string' ? d.default_mode : null);
        },
        () => undefined,
      );
    })();
    return () => {
      live = false;
    };
  }, [link, readPersona, readBackground]);

  const choosePersona = async (mode: Persona) => {
    if (!persona || personaWriter.locked || storeProblem(persona)) return;
    setPersonaPending(mode);
    setPersonaNote(null);
    try {
      const sent = await personaWriter.write('persona', { mode }, { kind: 'field' });
      if (!mounted.current) return;
      if (sent.ok) {
        showPersona(sent.result.state);
        setPersonaNote({ text: t('settings.agents.persona.saved'), failed: false });
      } else if (sent.kind === 'locked') {
        return;
      } else if (sent.kind === 'unknown') {
        setPersonaNote({ text: t('native.settings.persona_unknown', { why: sent.why }), failed: true });
        // Until it is read again, nothing is offered (no write revision is trusted).
        showPersona(null);
        await readPersona();
        if (mounted.current && personaRef.current) personaWriter.markStale(null);
      } else if (sent.kind === 'conflict') {
        setPersonaNote({ text: t('settings.agents.persona.conflict'), failed: true });
        await readPersona();
      } else if (sent.kind === 'unreachable') {
        setPersonaNote({ text: `${t('settings.not_saved')} ${unreachable}`, failed: true });
      } else if (sent.kind === 'blocked') {
        setPersonaNote({ text: sent.why, failed: true });
      } else {
        setPersonaNote({ text: `${t('settings.not_saved')} ${sent.why}`, failed: true });
      }
    } finally {
      if (mounted.current) setPersonaPending(null);
    }
  };

  const sendBackground = async (policy: Policy, token?: string) => {
    if (backgroundLock.current) return;
    backgroundLock.current = true;
    setPending(true);
    setNote(null);
    setConfirm(null);
    try {
      const answer = parseSetAnswer(await link.write('set_background_subagents', token ? { policy, confirmationToken: token } : { policy }));
      if (!mounted.current) return;
      setBackground(answer.state);
      if (answer.kind === 'confirm') {
        setConfirm({ policy, title: answer.title, message: answer.message, token: answer.token });
      } else {
        setAsked(null);
        setNote({ text: answer.changed ? t('settings.agents.background.applied') : t('settings.agents.background.applied_unchanged'), failed: false });
      }
    } catch (error) {
      if (!mounted.current) return;
      setAsked(null);
      if (error instanceof LinkNotLiveError) {
        setNote({ text: `${t('settings.agents.background.not_changed')} ${unreachable}`, failed: true });
      } else if (writeOutcome(error) === 'unknown') {
        setNote({ text: t('native.settings.background_unknown', { why: errorText(error) }), failed: true });
        setBackgroundStale(true);
        const read = await readBackgroundState(link);
        if (!mounted.current) return;
        if (read.kind === 'ok') {
          setBackground(read.state);
          setBackgroundStale(false);
        }
      } else {
        setNote({ text: `${t('settings.agents.background.not_changed')} ${errorText(error)}`, failed: true });
        await readBackground();
      }
    } finally {
      backgroundLock.current = false;
      if (mounted.current) setPending(false);
    }
  };

  const shownPersona = (personaPending ?? (persona?.value?.mode as Persona | undefined) ?? 'gentleman') as Persona;
  const personaInvalid = !!persona && storeProblem(persona) === 'invalid';
  const personaWritable = !!persona && !personaInvalid && writeRevisionOf(persona, 'global') !== null;
  const shownBackground = asked ? asked === 'on' : background?.effective === 'on';

  return (
    <Section icon="shield-check" title="Gentle AI" description={t('native.settings.gentle_ai_description', { machine })}>
      <Setting label={t('settings.agents.gentle_ai.persona')}>
        {personaWritable ? (
          <Choice label={t('settings.agents.gentle_ai.persona')} options={PERSONAS} value={shownPersona} pending={!!personaPending} onChange={(mode) => void choosePersona(mode)} />
        ) : (
          <Text style={styles.mono}>{personaUnserved || personaInvalid ? '—' : persona ? shownPersona : '…'}</Text>
        )}
      </Setting>
      {personaInvalid ? <Note tone="danger">{t('native.settings.persona_invalid', { machine })}</Note> : null}
      {personaNote ? <Note tone={personaNote.failed ? 'danger' : 'success'}>{personaNote.text}</Note> : null}
      {background ? (
        <>
          <Setting
            label={t('settings.agents.background.send_helpers')}
            hint={t('settings.agents.background.hint')}
          >
            <Switch
              label={t('settings.agents.background.send_helpers')}
              value={shownBackground}
              pending={pending}
              disabled={!!confirm || backgroundStale}
              onChange={(on) => {
                const policy: Policy = on ? 'on' : 'off';
                setAsked(policy);
                void sendBackground(policy);
              }}
            />
          </Setting>
          <Row label={t('settings.agents.background.title')} value={describeBackground(background)} />
        </>
      ) : backgroundUnserved ? (
        <Text style={styles.quiet}>{t('native.settings.background_unserved', { machine })}</Text>
      ) : backgroundUnreadable ? (
        <Text style={styles.quiet}>{t('native.settings.background_unreadable', { machine })}</Text>
      ) : null}
      {permission ? <Row label={t('settings.agents.gentle_ai.permissions')} value={permission} /> : null}
      {background?.source === 'project' ? <Note tone="warning">{t('native.settings.background_project')}</Note> : null}
      {confirm ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{confirm.title}</Text>
          {confirm.message ? <Text style={styles.quiet}>{confirm.message}</Text> : null}
          <View style={styles.actions}>
            <Button small kind="primary" icon="check" label={confirm.policy === 'on' ? t('settings.agents.background.turn_on') : t('settings.agents.background.turn_off')} disabled={pending} onPress={() => void sendBackground(confirm.policy, confirm.token)} />
            <Button
              small
              label={t('settings.agents.background.cancel')}
              onPress={() => {
                setConfirm(null);
                setAsked(null);
              }}
            />
          </View>
        </View>
      ) : null}
      {note ? <Note tone={note.failed ? 'danger' : 'success'}>{note.text}</Note> : null}
    </Section>
  );
}

const styles = themed(() => StyleSheet.create({
  quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  mono: { color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
  card: { gap: space.gap, padding: space.inset, borderRadius: radius.card, backgroundColor: colors.surface, marginTop: space.gap },
  cardTitle: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: space.gap },
}));
