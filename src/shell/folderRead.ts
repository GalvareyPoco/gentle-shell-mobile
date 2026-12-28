import { useEffect, useState } from 'react';

import { walkFiles } from '../files/walk';
import { GitReader } from '../git/repo';
import type { RelayClient } from '../relay/client';
import type { PaletteFolder } from './palette';

export type FolderClient = Pick<RelayClient, 'fsList' | 'exec'>;

export interface FolderSource {
  client(machineId: string): FolderClient | undefined;
}

export interface FolderAt {
  machineId: string;
  cwd: string;
  files: boolean;
  branches: boolean;
}

type Read = { key: string; files?: string[]; branches?: PaletteFolder['branches'] };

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
