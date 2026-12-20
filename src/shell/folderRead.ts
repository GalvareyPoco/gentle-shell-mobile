import { useEffect, useState } from 'react';

import { walkFiles } from '../files/walk';
import { GitReader } from '../git/repo';
import type { RelayClient } from '../relay/client';
import type { PaletteFolder } from './palette';

/** A machine's connection, as far as the folder's reads go. */
export type FolderClient = Pick<RelayClient, 'fsList' | 'exec'>;

/** The machines' connections (the fleet). */
export interface FolderSource {
  client(machineId: string): FolderClient | undefined;
}

/** The folder to read, or null while the palette is not open on one. */
export interface FolderAt {
  machineId: string;
  cwd: string;
  /** The machine lists folders (`files`). */
  files: boolean;
  /** The machine runs commands (`exec`): git's branches. */
  branches: boolean;
}

type Read = { key: string; files?: string[]; branches?: PaletteFolder['branches'] };

/** The folder as far as it was read (its root and machine at once, its files and branches as they arrive), or undefined with none asked for. */
export function useFolderRead(source: FolderSource, at: FolderAt | null): PaletteFolder | undefined {
  const key = at ? `${at.machineId}:${at.cwd}` : null;
  const machineId = at?.machineId ?? null;
  const cwd = at?.cwd;
  const canList = !!at?.files;
  const canGit = !!at?.branches;
  const [read, setRead] = useState<Read | null>(null);
  useEffect(() => {
    if (!key || !machineId || !cwd) return;
    const client = source.client(machineId);
    if (!client) return;
    let live = true;
    const keep = (part: Omit<Read, 'key'>) => live && setRead((last) => ({ ...(last?.key === key ? last : {}), key, ...part }));
    if (canList) void walkFiles((path) => client.fsList(path), cwd).then((list) => keep({ files: list }));
    if (canGit)
      new GitReader(client, cwd).branches().then(
        (b) => keep({ branches: b.branches }),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [key, machineId, cwd, canList, canGit, source]);
  if (!key || !machineId || !cwd) return undefined;
  return { machineId, root: cwd, ...(read?.key === key ? { files: read.files, branches: read.branches } : {}) };
}
