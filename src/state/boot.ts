import { Fleet } from '../machines/fleet';
import { MachineStore, scopedStorage, type KeyValueStorage } from '../machines/store';
import { setPhoneNotifications } from '../notifications';
import { expoNotifier, type Notifier } from '../notifications/notifier';
import { PhoneNotifications } from '../notifications/service';
import { DEMO_MACHINES } from '../relay/demo';
import { isDemoTransport } from '../relay/index';
import type { RelayTransport } from '../relay/transport';
import { TabStore } from './tabs';

export interface Ready {
  fleet: Fleet;
  tabs: TabStore;
  demo: boolean;
  notifications: PhoneNotifications;
}

export async function boot({ transport, storage, notifier }: { transport: RelayTransport; storage: KeyValueStorage; notifier?: Notifier }): Promise<Ready> {
  const demo = isDemoTransport(transport);
  const scoped = demo ? scopedStorage(storage, 'demo') : storage;
  const store = await MachineStore.load(scoped);
  if (demo && store.fresh) for (const machine of DEMO_MACHINES) await store.add(machine);
  const tabs = await TabStore.load(scoped);
  tabs.prune(store.machines.map((m) => m.id));
  const fleet = new Fleet({ store, transport });
  fleet.start();
  const notifications = new PhoneNotifications({ fleet, tabs, storage: scoped, notifier: notifier ?? expoNotifier() });
  setPhoneNotifications(notifications);
  void notifications.start();
  return { fleet, tabs, demo, notifications };
}
