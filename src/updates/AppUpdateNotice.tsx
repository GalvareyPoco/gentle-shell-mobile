import { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';

import { asksNow, subscribeAsks } from '../notifications/live/asks';
import { space } from '../theme';
import { useCovered } from '../ui/covers';
import { useKeyboardLift } from '../ui/keyboard';
import { Appear } from '../ui/motion';
import { appLocalVoice } from '../voice/local/app';
import { useAppUpdate, useInstallStep } from './app';
import { AppUpdateCard, useUpdateSheets } from './AppUpdateCard';
import type { AppRelease } from './appRelease';
import type { AppUpdates } from './appUpdates';

export const SETTLE_MS = 1000;

export interface AppUpdateNoticeProps {
  updates: AppUpdates;
  busy: boolean;
}

export function AppUpdateNotice({ updates, busy }: AppUpdateNoticeProps) {
  const { offer, skipError } = useAppUpdate(updates);
  return offer ? <Offer updates={updates} busy={busy} release={offer} skipError={skipError} /> : null;
}

function Offer({ updates, busy, release, skipError }: AppUpdateNoticeProps & { release: AppRelease; skipError: string | null }) {
  const sheets = useUpdateSheets();
  const quiet = useQuiet(busy, sheets.open);
  const downloading = useInstallStep(updates, release).kind === 'downloading';
  return (
    <>
      {quiet ? (
        <Appear>
          <View testID="app-update-notice" accessibilityLiveRegion={downloading ? 'none' : 'polite'} style={styles.notice}>
            <AppUpdateCard updates={updates} release={release} skipError={skipError} sheets={sheets} onLater={() => void updates.later(release.version)} />
          </View>
        </Appear>
      ) : null}
      {sheets.drawn}
    </>
  );
}

const nothing = () => undefined;
const asking = () => asksNow().size > 0;

function useDictating(): boolean {
  const [dictations] = useState(() => appLocalVoice()?.dictations ?? null);
  return useSyncExternalStore(dictations?.subscribe ?? (() => nothing), () => dictations?.inUse() ?? false);
}

function useQuiet(busy: boolean, ownSheet: boolean): boolean {
  const covered = useCovered();
  const keyboard = useKeyboardLift().up;
  const question = useSyncExternalStore(subscribeAsks, asking, asking);
  const dictating = useDictating();
  const [ownCover, setOwnCover] = useState(false);
  if (ownSheet && !ownCover) setOwnCover(true);
  if (ownCover && !ownSheet && !covered) setOwnCover(false);
  const inUse = busy || keyboard || question || dictating || (covered && !ownCover);
  const [settled, setSettled] = useState(false);
  if (inUse && settled) setSettled(false);
  useEffect(() => {
    if (inUse) return;
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [inUse]);
  return settled && !inUse;
}

const styles = StyleSheet.create({
  notice: { paddingHorizontal: space.gap, paddingVertical: space.gutter },
});
