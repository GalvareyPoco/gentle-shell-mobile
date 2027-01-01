import { Fleet } from '../machines/fleet';
import { MachineStore, scopedStorage, type KeyValueStorage, type Machine } from '../machines/store';
import { setPhoneNotifications } from '../notifications';
import { readLaunchLink } from '../notifications/launchLinks';
import { expoNotifier, type Notifier } from '../notifications/notifier';
import { PhoneNotifications } from '../notifications/service';
import { DEMO_MACHINES } from '../relay/demo';
import { isDemoTransport } from '../relay/index';
import type { RelayTransport } from '../relay/transport';
import { appClock } from '../relay/wakingClock';
import { createFlag } from './handoff';
import { TabStore } from './tabs';

export interface Ready {
  fleet: Fleet;
  tabs: TabStore;
  demo: boolean;
  notifications: PhoneNotifications;
}

export interface BootOptions {
  transport: RelayTransport;
  storage: KeyValueStorage;
  notifier?: Notifier;
  photoChat?: (isKnown: (machine: string) => boolean) => Promise<{ machine: string; sessionId: string } | null>;
}

const processStarted = createFlag();

async function chooseFirstScreen(tabs: TabStore, machines: readonly Machine[], photoChat: BootOptions['photoChat']): Promise<void> {
  if (processStarted.isRaised()) return;
  processStarted.raise();
  tabs.activate(null);
  const at = (place: string) => machines.find(({ host, port }) => `${host}:${port}` === place);
  const photo = await photoChat?.((place) => at(place) !== undefined).catch(() => null);
  const machine = photo && at(photo.machine);
  if (machine) tabs.open({ machineId: machine.id, sessionId: photo.sessionId, title: '' });
}

export async function boot({ transport, storage, notifier, photoChat }: BootOptions): Promise<Ready> {
  const demo = isDemoTransport(transport);
  const scoped = demo ? scopedStorage(storage, 'demo') : storage;
  const store = await MachineStore.load(scoped);
  if (demo && store.fresh) for (const machine of DEMO_MACHINES) await store.add(machine);
  const tabs = await TabStore.load(scoped);
  tabs.prune(store.machines.map((m) => m.id));
  await chooseFirstScreen(tabs, store.machines, photoChat);
  const fleet = new Fleet({ store, transport, clock: appClock });
  fleet.start();
  const notifications = new PhoneNotifications({ fleet, tabs, storage: scoped, notifier: notifier ?? expoNotifier() });
  readLaunchLink();
  setPhoneNotifications(notifications);
  void notifications.start();
  return { fleet, tabs, demo, notifications };
}
