import { bytesToBase64, utf8Encode } from './bytes';
import type { FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';

export type FakeFileContent = string | Uint8Array | { size: number; line: string };

export interface FakeFilesOptions {
  files?: Record<string, FakeFileContent>;
  dirs?: string[];
  ignored?: string[];
}

const NOT_FOUND = 'No such file or directory (os error 2)';
const MODIFIED = 1765000000000;

const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

export class FakeFiles {
  private readonly files: Record<string, FakeFileContent>;
  private readonly dirs = new Set<string>();
  private readonly ignored: Set<string>;

  constructor(options: FakeFilesOptions = {}) {
    this.files = options.files ?? {};
    this.ignored = new Set(options.ignored ?? []);
    for (const dir of options.dirs ?? []) this.addDir(dir);
    for (const path of Object.keys(this.files)) this.addDir(parentOf(path));
  }

  names(path: string): string[] {
    return this.children(path).map((c) => c.name);
  }

  handle(conn: FakeConnection, message: RelayMessage): boolean {
    const id = message.id;
    const path = String(message.path ?? '');
    if (message.type === 'fs_list') {
      if (!path.startsWith('/')) conn.deliver({ type: 'error', id, message: 'path must be absolute' });
      else if (!this.dirs.has(path)) conn.deliver({ type: 'error', id, message: path in this.files ? 'Not a directory (os error 20)' : NOT_FOUND });
      else {
        const entries = this.children(path)
          .filter((e) => message.showIgnored === true || !e.ignored)
          .map((e) => ({ name: e.name, isDir: e.isDir, hidden: e.name.startsWith('.'), ignored: e.ignored }));
        conn.deliver({ type: 'fs_list_result', id, entries, truncated: false });
      }
      return true;
    }
    if (message.type === 'fs_read') {
      const content = this.files[path];
      if (this.dirs.has(path)) conn.deliver({ type: 'error', id, message: 'Is a directory (os error 21)' });
      else if (content === undefined) conn.deliver({ type: 'error', id, message: NOT_FOUND });
      else {
        const limit = Math.max(0, Number(message.limit ?? 0));
        const { bytes, len } = this.read(content, limit);
        conn.deliver({ type: 'fs_read_result', id, len, modified: MODIFIED, data: bytesToBase64(bytes), truncated: bytes.length < len });
      }
      return true;
    }
    return false;
  }

  private addDir(path: string): void {
    for (let dir = path; !this.dirs.has(dir); dir = parentOf(dir)) {
      this.dirs.add(dir);
      if (dir === '/') break;
    }
  }

  private children(path: string): { name: string; isDir: boolean; ignored: boolean }[] {
    const prefix = path === '/' ? '/' : `${path}/`;
    const direct = (p: string) => p.startsWith(prefix) && p !== path && !p.slice(prefix.length).includes('/');
    const dirs = [...this.dirs].filter(direct).map((p) => p.slice(prefix.length)).sort(byName);
    const files = Object.keys(this.files).filter(direct).map((p) => p.slice(prefix.length)).sort(byName);
    return [
      ...dirs.map((name) => ({ name, isDir: true, ignored: this.ignored.has(prefix + name) })),
      ...files.map((name) => ({ name, isDir: false, ignored: this.ignored.has(prefix + name) })),
    ];
  }

  private read(content: FakeFileContent, limit: number): { bytes: Uint8Array; len: number } {
    if (typeof content === 'string') content = utf8Encode(content);
    if (content instanceof Uint8Array) return { bytes: content.subarray(0, limit), len: content.length };
    const line = utf8Encode(content.line);
    const size = Math.min(limit, content.size);
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i++) bytes[i] = line[i % line.length];
    return { bytes, len: content.size };
  }
}
