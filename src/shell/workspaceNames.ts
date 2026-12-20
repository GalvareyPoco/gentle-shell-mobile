import { createContext, useContext } from 'react';

export const WorkspaceNamesContext = createContext<Readonly<Record<string, string>>>({});

export function useWorkspaceNamesHere(): Readonly<Record<string, string>> {
  return useContext(WorkspaceNamesContext);
}
