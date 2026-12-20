import { act, renderHook } from '@testing-library/react-native';

import type { LeaveGuard } from '../../profiles/ProfilesEditor';
import { configPage, useOverlays } from '../overlays';

/** A guard that takes over every time and keeps the `go` it was handed (the editor's question, unanswered). */
function holdingGuard() {
  const held: (() => void)[] = [];
  const guard: LeaveGuard = (go) => (held.push(go), true);
  return { guard, held };
}

describe('useOverlays', () => {
  it('opens and closes at once without a guard', async () => {
    const { result } = await renderHook(() => useOverlays());
    expect(result.current.overlay).toBeNull();
    await act(async () => result.current.open({ kind: 'palette', category: 'workspaces' }));
    expect(result.current.overlay).toEqual({ kind: 'palette', category: 'workspaces' });
    await act(async () => result.current.close());
    expect(result.current.overlay).toBeNull();
  });

  it('asks the guard before closing or replacing; nothing changes until it lets go, and Cancel keeps it', async () => {
    const { result } = await renderHook(() => useOverlays());
    await act(async () => result.current.openConfig({ kind: 'profiles', machineId: 'box' }));
    const editor = holdingGuard();
    await act(async () => result.current.registerGuard(editor.guard));
    await act(async () => result.current.close());
    await act(async () => result.current.open({ kind: 'usage' }));
    expect(result.current.overlay).toEqual({ kind: 'config', pages: [{ kind: 'profiles', machineId: 'box' }] });
    expect(editor.held).toHaveLength(2);
    // "Discard" on the second question: the usage overlay shows.
    await act(async () => editor.held[1]());
    expect(result.current.overlay).toEqual({ kind: 'usage' });
    // The editor gone, nothing asks any more.
    await act(async () => result.current.registerGuard(null));
    await act(async () => result.current.close());
    expect(result.current.overlay).toBeNull();
  });

  it('replace changes the overlay without asking', async () => {
    const { result } = await renderHook(() => useOverlays());
    const editor = holdingGuard();
    await act(async () => result.current.registerGuard(editor.guard));
    await act(async () => result.current.replace({ kind: 'end', key: 'k', error: 'gone' }));
    expect(result.current.overlay).toEqual({ kind: 'end', key: 'k', error: 'gone' });
    expect(editor.held).toEqual([]);
  });

  it('walks the configuration overlay a page back, after the guard', async () => {
    const { result } = await renderHook(() => useOverlays());
    await act(async () => result.current.replace({ kind: 'config', pages: [{ kind: 'list' }, { kind: 'page', page: 'about' }] }));
    await act(async () => result.current.pageBack());
    expect(result.current.overlay).toEqual({ kind: 'config', pages: [{ kind: 'list' }] });
    const editor = holdingGuard();
    await act(async () => result.current.registerGuard(editor.guard));
    await act(async () => result.current.replace({ kind: 'config', pages: [{ kind: 'list' }, { kind: 'profiles' }] }));
    await act(async () => result.current.pageBack());
    expect(result.current.overlay).toEqual({ kind: 'config', pages: [{ kind: 'list' }, { kind: 'profiles' }] });
    await act(async () => editor.held[0]());
    expect(result.current.overlay).toEqual({ kind: 'config', pages: [{ kind: 'list' }] });
  });

  it('another tab closes Profiles (bound to its tab) but keeps any other overlay; both after the guard', async () => {
    const { result } = await renderHook(() => useOverlays());
    const shown: string[] = [];
    await act(async () => result.current.replace({ kind: 'config', pages: [{ kind: 'list' }] }));
    await act(async () => result.current.switchTab(() => shown.push('b')));
    expect(result.current.overlay).toEqual({ kind: 'config', pages: [{ kind: 'list' }] });
    await act(async () => result.current.replace({ kind: 'config', pages: [{ kind: 'list' }, { kind: 'profiles', machineId: 'box', sessionId: 's' }] }));
    const editor = holdingGuard();
    await act(async () => result.current.registerGuard(editor.guard));
    await act(async () => result.current.switchTab(() => shown.push('c')));
    expect(shown).toEqual(['b']);
    expect(result.current.overlay?.kind).toBe('config');
    await act(async () => editor.held[0]());
    expect(shown).toEqual(['b', 'c']);
    expect(result.current.overlay).toBeNull();
  });
});

describe('configPage', () => {
  it('names the configuration overlay’s pages; other routes are stack screens', () => {
    expect(configPage({ name: 'SettingsPage', page: 'about' })).toEqual({ kind: 'page', page: 'about' });
    expect(configPage({ name: 'Profiles', machineId: 'box', sessionId: 's' })).toEqual({ kind: 'profiles', machineId: 'box', sessionId: 's' });
    expect(configPage({ name: 'Providers', machineId: 'box' })).toEqual({ kind: 'providers', machineId: 'box' });
    expect(configPage({ name: 'ScanMachine' })).toBeNull();
  });
});
