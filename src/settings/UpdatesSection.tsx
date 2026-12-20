import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { linkFailure, type DesktopLink } from '../controls/desktopLink';
import { t as translate, useT } from '../i18n';
import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { Section } from '../screens/SettingsParts';
import { alpha, colors, radius, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Ico } from '../ui/Lucide';
import { confirmUpdate, runUpdate, type UpdateCommand, type UpdateHost, type UpdateRun } from '../updates/ctl';
import { fetchEngramLatest, fetchShellLatest, phoneFetch, type Fetcher } from '../updates/latest';
import { readSkipped, skipVersion } from '../updates/skip';
import { engramNotesUrl, installedVersion, lastOutputLines, offerFromLatest, offerFromStatus, parseUpdateStatus, piUpdateAvailable, statusRows, versionsLine, type UpdateOffer, type UpdateStatus } from '../updates/status';
import { Note, Row } from './parts';

const ENGRAM = 'Engram';
const GENTLE_SHELL = 'Gentle Shell';

type Read = { kind: 'reading' } | { kind: 'ok'; status: UpdateStatus } | { kind: 'unserved' } | { kind: 'failed'; message: string } | { kind: 'down' };

type ShellResult = { kind: 'installed'; version: string; lines: string[] } | { kind: 'failed'; lines: string[] };
type PiResult = { lines: string[]; failed: boolean };

export interface UpdatesSectionProps {
  link: DesktopLink;
  machine: string;
  machineId: string;
  host: UpdateHost | null;
  storage?: KeyValueStorage;
  fetcher?: Fetcher;
  openUrl?(url: string): void;
}

function appStorage(): KeyValueStorage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    return new MemoryStorage();
  }
}

function openLink(url: string): void {
  void Linking.openURL(url).catch(() => undefined);
}

/** One read of the machine's answer; one that doesn't come gets the latest release from npm instead. */
async function loadStatus(link: DesktopLink, refresh: boolean, fetcher: Fetcher): Promise<{ read: Read; shellLatest?: string | null }> {
  try {
    return { read: { kind: 'ok', status: parseUpdateStatus(await link.request('get_update_status', refresh ? { refresh: true } : {})) } };
  } catch (error) {
    const failure = linkFailure(error, link);
    if (failure.kind === 'down') return { read: { kind: 'down' } };
    const read: Read = failure.kind === 'unserved' ? { kind: 'unserved' } : { kind: 'failed', message: failure.message };
    return { read, shellLatest: await fetchShellLatest(fetcher) };
  }
}

export function UpdatesSection({ link, machine, machineId, host, storage: given, fetcher = phoneFetch, openUrl = openLink }: UpdatesSectionProps) {
  useTheme();
  const t = useT();
  const [storage] = useState(() => given ?? appStorage());
  const [read, setRead] = useState<Read>({ kind: 'reading' });
  const [checking, setChecking] = useState(false);
  const [shellLatest, setShellLatest] = useState<string | null | undefined>(undefined);
  const [engramLatest, setEngramLatest] = useState<string | null | undefined>(undefined);
  const [skipped, setSkipped] = useState<string | null>(null);
  const [skipError, setSkipError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ command: UpdateCommand; target: string | null } | null>(null);
  const [running, setRunning] = useState<UpdateCommand | null>(null);
  const [shellResult, setShellResult] = useState<ShellResult | null>(null);
  const [piResult, setPiResult] = useState<PiResult | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const readStatus = (refresh: boolean): Promise<void> =>
    loadStatus(link, refresh, fetcher).then(({ read: next, shellLatest: latest }) => {
      if (!mounted.current) return;
      setRead(next);
      if (latest !== undefined) setShellLatest(latest);
    });

  const readEngram = (): Promise<void> =>
    fetchEngramLatest(fetcher).then((latest) => {
      if (mounted.current) setEngramLatest(latest);
    });

  useEffect(() => {
    let live = true;
    void loadStatus(link, false, fetcher).then(({ read: next, shellLatest: latest }) => {
      if (!live) return;
      setRead(next);
      if (latest !== undefined) setShellLatest(latest);
    });
    void fetchEngramLatest(fetcher).then((latest) => live && setEngramLatest(latest));
    void readSkipped(storage, machineId).then((version) => live && setSkipped(version));
    return () => {
      live = false;
    };
  }, [link, fetcher, storage, machineId]);

  const check = async () => {
    if (checking) return;
    setChecking(true);
    await Promise.all([readStatus(true), readEngram()]);
    if (mounted.current) setChecking(false);
  };

  const skip = async (version: string) => {
    setSkipError(null);
    try {
      await skipVersion(storage, machineId, version);
      if (mounted.current) setSkipped(version);
    } catch (error) {
      if (mounted.current) setSkipError(`${translate('settings.updates.skip_error')} ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** The confirmed run: the confirmation is made here, by the sheet's button, and nowhere else. */
  // A ref, not the state: two confirms before a redraw must still run once.
  const inFlight = useRef(false);
  const run = async (command: UpdateCommand, target: string | null) => {
    if (inFlight.current || running || !host) return;
    inFlight.current = true;
    const confirmation = confirmUpdate(command);
    setConfirm(null);
    setRunning(command);
    if (command === 'upgrade') setShellResult(null);
    else setPiResult(null);
    const outcome: UpdateRun = await runUpdate(host, confirmation);
    if (!mounted.current) return;
    inFlight.current = false;
    setRunning(null);
    const lines = lastOutputLines(outcome.text);
    if (!outcome.ok && outcome.timeout) lines.push(translate('native.updates.timeout'));
    if (command === 'upgrade') {
      setShellResult(outcome.ok ? { kind: 'installed', version: installedVersion(outcome.text, target ?? ''), lines } : { kind: 'failed', lines });
    } else {
      if (lines.length === 0) lines.push(translate(outcome.ok ? 'settings.updates.pi.finished' : 'settings.updates.pi.failed'));
      setPiResult({ lines, failed: !outcome.ok });
    }
    void readStatus(false);
  };

  const status = read.kind === 'ok' ? read.status : null;
  const fallback = read.kind === 'unserved' || read.kind === 'failed';
  let offer: UpdateOffer | null = status ? offerFromStatus(status, skipped) : fallback ? offerFromLatest(shellLatest ?? null, skipped) : null;
  // The version just installed: the machine's Shell still reports the old one until its tabs restart.
  if (offer && shellResult?.kind === 'installed' && shellResult.version === offer.latest) offer = null;
  const pi = status ? piUpdateAvailable(status) : false;
  const canExec = !!host?.capabilities.exec;
  const busy = running !== null;
  const latestWords = (latest: string | null | undefined) =>
    latest === undefined ? t('updates.status.not_checked_yet') : latest === null ? t('updates.status.couldnt_check') : t('native.updates.latest_only', { version: latest });

  return (
    <Section icon="refresh-cw" title={t('settings.updates.backend.section')} description={t('native.updates.description', { machine })}>
      {read.kind === 'reading' ? <Text style={styles.quiet}>{t('settings.updates.checking')}</Text> : null}
      {read.kind === 'down' ? <Note tone="danger">{t('native.settings.not_connected', { machine })}</Note> : null}
      {read.kind === 'unserved' ? <Note tone="info">{t('native.updates.unserved', { machine })}</Note> : null}
      {read.kind === 'failed' ? <Note tone="warning">{t('native.updates.read_failed', { machine, error: read.message })}</Note> : null}
      {status || fallback ? <Row label={t('settings.updates.backend.versions')} value={versionsLine(status)} /> : null}
      {status ? statusRows(status).map(([label, value]) => <Row key={label} label={label} value={value} />) : null}
      {fallback ? <Row label={t('updates.status.gentle_shell')} value={latestWords(shellLatest)} /> : null}
      {read.kind !== 'reading' ? (
        <View style={styles.actions}>
          <Button small icon="refresh-cw" label={checking ? t('settings.updates.checking') : t('settings.updates.check')} disabled={checking} onPress={() => void check()} />
        </View>
      ) : null}
      {!canExec && (offer || pi) ? <Note tone="info">{t('native.updates.no_exec', { machine })}</Note> : null}
      {offer ? (
        <View style={[styles.card, styles.offer]}>
          <View style={styles.head}>
            <Ico name="arrow-up" color={colors.accent} size={14} />
            <Text style={styles.title}>{`${GENTLE_SHELL} ${offer.latest} ${t('settings.updates.card.available')}`}</Text>
          </View>
          <Text style={styles.quiet}>{offer.current ? `${t('settings.updates.card.you_have')} ${offer.current}` : t('native.updates.installed_unknown')}</Text>
          <Text style={styles.quiet}>{t('native.updates.what_it_does', { machine })}</Text>
          <View style={styles.buttons}>
            {canExec ? (
              <Button
                small
                kind="primary"
                icon="arrow-up"
                label={running === 'upgrade' ? t('settings.updates.updating') : t('settings.updates.update_now')}
                disabled={busy}
                onPress={() => setConfirm({ command: 'upgrade', target: offer.latest })}
              />
            ) : null}
            <Button small label={t('settings.updates.release_notes')} onPress={() => openUrl(offer.notesUrl)} />
            <Button small label={t('settings.updates.card.skip')} disabled={busy} onPress={() => void skip(offer.latest)} />
          </View>
          {running === 'upgrade' ? <Text style={styles.quiet}>{t('settings.updates.card.several_minutes')}</Text> : null}
          {skipError ? <Output lines={[skipError]} failed /> : null}
        </View>
      ) : null}
      {shellResult ? <ShellResultCard result={shellResult} machine={machine} /> : null}
      {canExec && (pi || running === 'update') ? (
        <View style={styles.actions}>
          <Button small icon="arrow-up" label={running === 'update' ? t('settings.updates.updating_pi') : t('settings.updates.update_pi')} disabled={busy} onPress={() => setConfirm({ command: 'update', target: null })} />
        </View>
      ) : null}
      {running === 'update' ? <Text style={styles.quiet}>{t('settings.updates.card.several_minutes')}</Text> : null}
      {piResult ? <Output lines={piResult.lines} failed={piResult.failed} /> : null}
      <Row label={ENGRAM} value={latestWords(engramLatest)} />
      {engramLatest ? (
        <View style={styles.actions}>
          <Button small label={t('settings.updates.release_notes')} onPress={() => openUrl(engramNotesUrl(engramLatest))} />
        </View>
      ) : null}
      <Note tone="info">{t('native.updates.engram_view_only')}</Note>
      {confirm ? (
        <ConfirmSheet
          kind="primary"
          title={confirm.command === 'upgrade' ? t('native.updates.confirm_shell_title', { machine }) : t('native.updates.confirm_pi_title', { machine })}
          body={confirm.command === 'upgrade' ? t('native.updates.confirm_shell_body', { machine }) : t('native.updates.confirm_pi_body', { machine })}
          confirm={confirm.command === 'upgrade' ? t('settings.updates.update_now') : t('settings.updates.update_pi')}
          onConfirm={() => void run(confirm.command, confirm.target)}
          onCancel={() => setConfirm(null)}
        />
      ) : null}
    </Section>
  );
}

function ShellResultCard({ result, machine }: { result: ShellResult; machine: string }) {
  useTheme();
  const t = useT();
  const installed = result.kind === 'installed';
  const color = installed ? colors.success : colors.danger;
  return (
    <View style={[styles.card, { backgroundColor: alpha(color, 0.1) }]}>
      <View style={styles.head}>
        <Ico name={installed ? 'check' : 'circle-x'} color={color} size={14} />
        <Text accessibilityRole={installed ? undefined : 'alert'} style={styles.title}>
          {installed ? `${GENTLE_SHELL} ${result.version} ${t('settings.updates.result.installed')}` : t('settings.updates.result.failed')}
        </Text>
      </View>
      <Text style={styles.quiet}>{installed ? t('native.updates.installed_note', { machine }) : t('settings.updates.result.failed_note')}</Text>
      {result.lines.length ? <Output lines={result.lines} failed={!installed} /> : null}
    </View>
  );
}

function Output({ lines, failed }: { lines: string[]; failed: boolean }) {
  useTheme();
  return (
    <View style={styles.output}>
      {lines.map((line, i) => (
        <Text key={i} style={[styles.mono, { color: failed ? colors.danger : colors.muted }]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    actions: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
    card: { marginTop: space.gap, padding: space.inset, gap: space.gap, borderRadius: radius.row },
    offer: { backgroundColor: alpha(colors.accent, 0.1) },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    title: { flex: 1, color: colors.fg, fontSize: type.body, fontWeight: '500' },
    output: { marginTop: 4, padding: space.gap, borderRadius: radius.row, backgroundColor: colors.well, gap: 2 },
    mono: { fontFamily: type.monoFamily, fontSize: 12, lineHeight: 17 },
  }),
);
