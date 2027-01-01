import { MemoryStorage } from '../../machines/store';
import { flush } from '../../testing/relayHarness';
import { DESTINATION_KEY, DestinationStore } from '../destination';

const SHOP = { machineId: 'm1', root: '/shop', name: 'shop' };
const DOCS = { machineId: 'm1', root: '/docs', name: 'docs' };

async function stored(storage: MemoryStorage) {
  const store = new DestinationStore(storage);
  await store.load();
  return store;
}

describe('the folder of the next session, stored', () => {
  it('keeps what was chosen apart from the default, both for the next start', async () => {
    const storage = new MemoryStorage();
    const first = await stored(storage);
    first.offer(SHOP);
    first.choose(DOCS);
    await flush();
    expect((await stored(storage)).snapshot()).toEqual({ loaded: true, chosen: DOCS, offered: SHOP });
  });

  it('chosen before what was stored is read, wins over it', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(DESTINATION_KEY, JSON.stringify({ chosen: SHOP, offered: null }));
    const store = new DestinationStore(storage);
    store.choose(DOCS);
    await store.load();
    expect(store.snapshot().chosen).toEqual(DOCS);
  });

  it.each(['', '{"chosen":', '[]', '{"chosen":{"root":3}}'])('damaged (%s) is as none', async (raw) => {
    const storage = new MemoryStorage();
    await storage.setItem(DESTINATION_KEY, raw);
    expect((await stored(storage)).snapshot()).toEqual({ loaded: true, chosen: null, offered: null });
  });
});
