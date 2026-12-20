import { resolvePage } from '../reach';

const box = { name: 'Workstation', host: '100.101.102.103' };

describe('resolvePage', () => {
  it('loads a page that is not on a loopback host as it is, without probing', async () => {
    const probe = jest.fn(async () => true);
    expect(await resolvePage({ url: 'https://example.com/', agent: true }, box, probe)).toEqual({ kind: 'direct', url: 'https://example.com/' });
    expect(probe).not.toHaveBeenCalled();
  });

  it('loads a loopback page the user typed as it is: the phone’s own', async () => {
    const probe = jest.fn(async () => true);
    expect(await resolvePage({ url: 'http://localhost:8081/', agent: false }, null, probe)).toEqual({ kind: 'direct', url: 'http://localhost:8081/' });
    expect(probe).not.toHaveBeenCalled();
  });

  it('opens an agent’s loopback page through the machine’s address when the port answers there', async () => {
    const probe = jest.fn(async () => true);
    expect(await resolvePage({ url: 'http://localhost:5173/app?x=1', agent: true }, box, probe)).toEqual({ kind: 'machine', url: 'http://100.101.102.103:5173/app?x=1', host: '100.101.102.103' });
    expect(probe).toHaveBeenCalledWith('http://100.101.102.103:5173/app?x=1');
  });

  it('says why when the port does not answer on the machine’s address', async () => {
    const probe = jest.fn(async () => false);
    expect(await resolvePage({ url: 'http://127.0.0.1:4100/tok/d/login/', agent: true }, box, probe)).toEqual({
      kind: 'unreachable',
      reason: 'loopback',
      address: '127.0.0.1:4100',
      machine: 'Workstation',
      tried: 'http://100.101.102.103:4100/tok/d/login/',
    });
  });

  it('a probe that throws counts as no answer', async () => {
    const probe = jest.fn(async () => {
      throw new Error('network');
    });
    expect((await resolvePage({ url: 'http://localhost:3000/', agent: true }, box, probe)).kind).toBe('unreachable');
  });

  it('says why when the machine that opened it is gone', async () => {
    const probe = jest.fn(async () => true);
    expect(await resolvePage({ url: 'http://localhost:3000/', agent: true }, null, probe)).toEqual({ kind: 'unreachable', reason: 'machine', address: 'localhost:3000', machine: '', tried: null });
    expect(probe).not.toHaveBeenCalled();
  });

  it('loads it as it is when the machine is reached on the phone’s own loopback (an emulator through adb reverse)', async () => {
    const probe = jest.fn(async () => false);
    expect(await resolvePage({ url: 'http://localhost:3000/', agent: true }, { name: 'Here', host: '127.0.0.1' }, probe)).toEqual({ kind: 'direct', url: 'http://localhost:3000/' });
  });
});
