import type { RelayClient } from '../../relay/client';
import { folderName, normalizeFolder } from '../../shell/sidebar';
import { useAsync } from '../../ui/useAsync';

export function useFolderLabel(client: Pick<RelayClient, 'browse'>, cwd = '~'): string {
  const folder = normalizeFolder(cwd) || '~';
  const isPath = folder !== '~';
  const home = useAsync(async () => (isPath ? normalizeFolder((await client.browse('~')).path) : null), [client, isPath]);
  return isPath && folder !== home.data ? folderName(folder) : '~';
}
