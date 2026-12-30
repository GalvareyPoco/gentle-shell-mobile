import { useEffect, useState } from 'react';

import { useT } from '../i18n';
import { formatAddress } from '../machines/address';
import { launchLinks } from '../notifications/launchLinks';
import { useFleet } from '../state/FleetContext';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { tailnetAddress } from './AddMachineScanner';
import { machineFromDeepLink } from './links';

type Asking = { host: string; port: number; error?: string; busy?: boolean };

export function DeepLinkAdd() {
  const t = useT();
  const fleet = useFleet();
  const [asking, setAsking] = useState<Asking | null>(null);

  useEffect(() => {
    let live = true;
    const take = (url: string | null | undefined) => {
      if (!live || typeof url !== 'string') return;
      const link = machineFromDeepLink(url);
      if (link.kind !== 'tailnet') return;
      setAsking({ host: link.host, port: link.port });
    };
    launchLinks.getInitialURL().then(take, () => undefined);
    const sub = launchLinks.addEventListener('url', (event: { url: string }) => take(event.url));
    return () => {
      live = false;
      sub?.remove();
    };
  }, []);

  if (!asking) return null;
  const add = async () => {
    setAsking({ ...asking, busy: true, error: undefined });
    try {
      await fleet.store.add({ name: '', address: tailnetAddress(asking) });
    } catch (e) {
      setAsking({ ...asking, busy: false, error: e instanceof Error ? e.message : String(e) });
      return;
    }
    setAsking(null);
  };
  return (
    <ConfirmSheet
      title={t('native.discovery.add_title', { host: asking.host })}
      body={t('native.discovery.link_asks', { address: `tailscale://${formatAddress(asking)}` })}
      confirm={t('settings.remote.machines.add')}
      kind="primary"
      busy={asking.busy}
      error={asking.error}
      onConfirm={() => void add()}
      onCancel={() => setAsking(null)}
    />
  );
}
