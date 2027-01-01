import type { FsListing } from '../relay/tools';
import { fuzzyScore } from '../shell/palette';
import { childPath } from './view';

export const WALK_CAP = 5000;
export const WALK_FOLDERS = 400;

export async function walkFiles(list: (path: string) => Promise<FsListing>, root: string, { cap = WALK_CAP, folders = WALK_FOLDERS, wanted = () => true }: { cap?: number; folders?: number; wanted?: () => boolean } = {}): Promise<string[]> {
  const files: string[] = [];
  const queue: { path: string; rel: string }[] = [{ path: root, rel: '' }];
  let opened = 0;
  while (queue.length && files.length < cap && opened < folders && wanted()) {
    const { path, rel } = queue.shift()!;
    opened++;
    let listing: FsListing;
    try {
      listing = await list(path);
    } catch {
      continue;
    }
    for (const entry of listing.entries) {
      const relative = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDir) queue.push({ path: childPath(path, entry.name), rel: relative });
      else if (files.length < cap) files.push(relative);
    }
  }
  return files;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function rankFiles(files: readonly string[], query: string, cap: number): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return files.slice(0, cap);
  const scored: [number, number, number][] = [];
  files.forEach((path, i) => {
    const name = fuzzyScore(needle, nameOf(path));
    const whole = name === null ? fuzzyScore(needle, path) : null;
    const score = name ?? (whole === null ? null : whole + 50);
    if (score !== null) scored.push([score, path.length, i]);
  });
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return scored.slice(0, cap).map(([, , i]) => files[i]);
}
