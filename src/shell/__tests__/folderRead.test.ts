import { act, renderHook } from '@testing-library/react-native';

import type { ExecResult, FsListing } from '../../relay/tools';
import { useFolderRead, type FolderAt, type FolderClient, type FolderSource } from '../folderRead';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const listing = (names: string[]): FsListing => ({ entries: names.map((name) => ({ name, isDir: false }) as FsListing['entries'][number]), truncated: false });
const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: '', truncated: false });
const TWO_BRANCHES = '*\0main\0abc1234\0\n \0dev\0def5678\0\n';

/** A machine whose branch reads answer, one per read, from `branches` (two branches once they run out). */
function fakeClient(...branches: Promise<ExecResult>[]) {
  const client = {
    fsList: jest.fn((_path: string) => Promise.resolve(listing(['a.ts', 'b.ts']))),
    exec: jest.fn((req: { argv: string[] }) => (req.argv.includes('rev-parse') ? Promise.resolve(ok('/repo\n')) : (branches.shift() ?? Promise.resolve(ok(TWO_BRANCHES))))),
  };
  return client as typeof client & FolderClient;
}

const AT: FolderAt = { machineId: 'box', cwd: '/repo', files: true, branches: true };

async function setup(at: FolderAt | null, client: FolderClient | null = fakeClient()) {
  const source: FolderSource = { client: jest.fn(() => client ?? undefined) };
  const hook = await renderHook((a: FolderAt | null) => useFolderRead(source, a), { initialProps: at });
  return { source, hook };
}

describe('useFolderRead', () => {
  it('reads nothing while no folder is asked for', async () => {
    const { source, hook } = await setup(null);
    expect(hook.result.current).toBeUndefined();
    expect(source.client).not.toHaveBeenCalled();
  });

  it('gives the folder, then its files and branches as they arrive', async () => {
    const client = fakeClient();
    const { hook } = await setup(AT, client);
    await act(async () => {});
    expect(hook.result.current?.machineId).toBe('box');
    expect(hook.result.current?.root).toBe('/repo');
    expect(hook.result.current?.files).toEqual(['a.ts', 'b.ts']);
    expect(hook.result.current?.branches?.map((b) => b.name)).toEqual(['main', 'dev']);
    expect(client.fsList).toHaveBeenCalledWith('/repo');
  });

  it('shows each part as it arrives', async () => {
    const branches = deferred<ExecResult>();
    const { hook } = await setup(AT, fakeClient(branches.promise));
    await act(async () => {});
    expect(hook.result.current).toEqual({ machineId: 'box', root: '/repo', files: ['a.ts', 'b.ts'], branches: undefined });
    await act(async () => branches.resolve(ok(TWO_BRANCHES)));
    expect(hook.result.current?.files).toEqual(['a.ts', 'b.ts']);
    expect(hook.result.current?.branches?.map((b) => b.name)).toEqual(['main', 'dev']);
  });

  it('reads only what the machine offers', async () => {
    const client = fakeClient();
    const { hook } = await setup({ ...AT, branches: false }, client);
    await act(async () => {});
    expect(hook.result.current?.files).toEqual(['a.ts', 'b.ts']);
    expect(hook.result.current?.branches).toBeUndefined();
    expect(client.exec).not.toHaveBeenCalled();
  });

  it('keeps the files when git fails', async () => {
    const { hook } = await setup(AT, fakeClient(Promise.resolve({ code: 128, stdout: '', stderr: 'not a git repository', truncated: false })));
    await act(async () => {});
    expect(hook.result.current?.files).toEqual(['a.ts', 'b.ts']);
    expect(hook.result.current?.branches).toBeUndefined();
  });

  it('reads nothing for a machine with no connection', async () => {
    const { hook } = await setup(AT, null);
    await act(async () => {});
    expect(hook.result.current).toEqual({ machineId: 'box', root: '/repo' });
  });

  it('is gone once no folder is asked for, and drops a read that ends after', async () => {
    const late = deferred<ExecResult>();
    const again = deferred<ExecResult>();
    const { hook } = await setup({ ...AT, files: false }, fakeClient(late.promise, again.promise));
    await hook.rerender(null);
    expect(hook.result.current).toBeUndefined();
    await act(async () => late.resolve(ok('*\0stale\0abc1234\0\n')));
    // Asked again: the read dropped is not shown, the new one is.
    await hook.rerender({ ...AT, files: false });
    expect(hook.result.current).toEqual({ machineId: 'box', root: '/repo' });
    await act(async () => again.resolve(ok('*\0main\0abc1234\0\n')));
    expect(hook.result.current?.branches?.map((b) => b.name)).toEqual(['main']);
  });

  it('does not show another folder’s read', async () => {
    const { hook } = await setup(AT);
    await act(async () => {});
    await hook.rerender({ ...AT, cwd: '/elsewhere', files: false, branches: false });
    expect(hook.result.current).toEqual({ machineId: 'box', root: '/elsewhere' });
  });
});
