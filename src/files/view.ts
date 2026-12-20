import { decodeUtf8 } from '../relay/bytes';
import type { FsEntry, FsFile } from '../relay/tools';

export const READ_LIMIT = 512 * 1024;
export const MAX_LINES = 5000;
/** A NUL in this many first bytes makes a file binary, as git judges it. */
const SNIFF = 8000;

export type ShownFile =
  | { kind: 'text'; text: string; lines: string[]; truncated: boolean; cutLines: boolean }
  | { kind: 'binary' }
  | { kind: 'empty' };

export function classifyFile(file: FsFile): ShownFile {
  const { data } = file;
  if (data.length === 0 && file.len === 0) return { kind: 'empty' };
  if (data.subarray(0, SNIFF).includes(0)) return { kind: 'binary' };
  const { text, pending, invalid } = decodeUtf8(data);
  // A character the read's limit cut is dropped; one cut anywhere else isn't text.
  if (invalid || (pending && !file.truncated)) return { kind: 'binary' };
  const all = text.split(/\r?\n/);
  if (all.length > 1 && all[all.length - 1] === '') all.pop();
  const cutLines = all.length > MAX_LINES;
  return { kind: 'text', text, lines: cutLines ? all.slice(0, MAX_LINES) : all, truncated: file.truncated, cutLines };
}

/** A monospace digit's width, in ems (the code fonts' advance is about 0.6). */
const DIGIT_EM = 0.62;

/**
 * A line-number gutter's width: room for the largest number's digits at `fontSize`, plus its
 * padding on both sides, as the desktop editor's gutter is sized from the last line.
 */
export function gutterWidth(largest: number, fontSize: number, padding: { left: number; right: number }): number {
  const digits = String(Math.max(1, Math.floor(largest))).length;
  return Math.ceil(digits * fontSize * DIGIT_EM) + padding.left + padding.right;
}

export function isMarkdown(path: string): boolean {
  return /\.(md|markdown|mdx)$/i.test(path);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

const byName = (a: FsEntry, b: FsEntry) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export function sortEntries(entries: FsEntry[]): FsEntry[] {
  return [...entries.filter((e) => e.isDir).sort(byName), ...entries.filter((e) => !e.isDir).sort(byName)];
}

export function childPath(path: string, name: string): string {
  return path.endsWith('/') ? `${path}${name}` : `${path}/${name}`;
}
