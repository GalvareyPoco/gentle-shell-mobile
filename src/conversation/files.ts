import { t } from '../i18n';
import type { Clock, TimerHandle } from '../relay/clock';
import { RelayRequestError } from '../relay/errors';

export const FILES_LIMIT = 15 * 1024 * 1024;
export const SAVE_TIMEOUT_MS = 120_000;

const FILES_HEADER = 'Attached files:';
const IMAGE_NOTE = /^\[Image: original [1-9]\d*x[1-9]\d*, displayed at [1-9]\d*x[1-9]\d*\. Multiply coordinates by \d+\.\d{2} to map to original image\.\]$/;
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
const ABSOLUTE = /^(\/|[A-Za-z]:[\\/]|\\\\)/;

export function cleanName(name: string): string {
  const last = name.split(/[/\\]/).at(-1) ?? '';
  const clean = last.replace(UNSAFE, '').trim();
  return clean === '' || clean === '.' || clean === '..' ? 'file' : clean;
}

export function serverPath(value: unknown): string | null {
  return typeof value === 'string' && ABSOLUTE.test(value) && value.search(UNSAFE) < 0 ? value : null;
}

export function splitFiles(text: string, images = 0): { text: string; files: string[] } {
  let lines = text.trimEnd().split('\n').map((line) => line.replace(/\r$/, ''));
  for (let left = images; left > 0 && IMAGE_NOTE.test(lines.at(-1) ?? ''); left--) lines = lines.slice(0, -1).join('\n').trimEnd().split('\n');
  let at = lines.length;
  while (at > 0 && lines[at - 1].startsWith('- ') && lines[at - 1].length > 2) at--;
  if (at === 0 || at === lines.length || lines[at - 1] !== FILES_HEADER || (at > 1 && lines[at - 2])) return { text, files: [] };
  return { text: lines.slice(0, Math.max(at - 2, 0)).join('\n').trimEnd(), files: lines.slice(at).map((line) => line.slice(2)) };
}

export function withFiles(text: string, paths: readonly string[]): string {
  const before = splitFiles(text);
  const block = [FILES_HEADER, ...[...before.files, ...paths].map((path) => `- ${path}`)].join('\n');
  return before.text ? `${before.text}\n\n${block}` : block;
}

export function joinTexts(...texts: string[]): string {
  const said = texts.filter((text) => text.trim());
  if (said.length < 2) return said[0] ?? '';
  const parts = said.map((text) => splitFiles(text));
  const text = parts.map((part) => part.text).filter((part) => part.trim()).join('\n\n');
  const files = parts.flatMap((part) => part.files);
  return files.length ? withFiles(text, files) : text;
}

export function messageLine(message: string): string {
  const { text, files } = splitFiles(message);
  return [text.split(/\s+/).filter(Boolean).join(' '), ...files.map(cleanName)].filter(Boolean).join(' · ');
}

export interface FileSource {
  readonly name: string;
  readonly size: number;
  read(): Promise<string>;
  release(): void;
}

export type SaveFile = (name: string, data: string) => Promise<string>;
export type FileState = 'ready' | 'saving' | 'saved' | 'failed';

export class AttachedFile {
  readonly name: string;
  readonly size: number;
  state: FileState = 'ready';
  path: string | null = null;
  removed = false;
  private asked: Promise<void> | null = null;
  private unanswered = false;
  private released = false;
  private readonly listeners = new Set<() => void>();
  private letGo: () => void = () => undefined;
  private readonly gone = new Promise<void>((resolve) => (this.letGo = resolve));

  constructor(private readonly source: FileSource) {
    this.name = cleanName(source.name);
    this.size = source.size;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getState = (): FileState => this.state;

  async save(send: SaveFile, clock: Clock): Promise<void> {
    if (this.path !== null || this.removed) return;
    const again = this.unanswered;
    this.asked ??= this.ask(send);
    this.set('saving');
    let timer: TimerHandle | null = null;
    const late = new Promise<never>((_, reject) => {
      timer = clock.setTimeout(() => {
        this.unanswered = !again;
        if (again) this.asked = null;
        reject(new RelayRequestError(t('native.composer.file_unanswered', { name: this.name }), 'timeout'));
      }, SAVE_TIMEOUT_MS);
    });
    try {
      await Promise.race([this.asked, late, this.gone]);
    } catch (error) {
      this.set('failed');
      throw error;
    } finally {
      if (timer !== null) clock.clearTimeout(timer);
    }
  }

  remove(): void {
    this.removed = true;
    this.release();
    this.letGo();
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.source.release();
  }

  private ask(send: SaveFile): Promise<void> {
    const asked: Promise<void> = this.source
      .read()
      .catch(() => {
        throw new Error(t('phone.ui.file_unreadable', { name: this.name }));
      })
      .then((data) => send(this.name, data))
      .then(
        (path) => {
          if (this.path !== null) return;
          this.path = path;
          this.release();
          this.set('saved');
        },
        (error: unknown) => {
          if (this.asked === asked) this.asked = null;
          this.unanswered = false;
          throw error;
        },
      );
    asked.catch(() => undefined);
    return asked;
  }

  private set(state: FileState): void {
    if (this.state === state) return;
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}

export function overLimit(files: readonly Pick<AttachedFile, 'name' | 'size'>[]): string | null {
  let total = 0;
  for (const file of files) {
    total += file.size;
    if (total > FILES_LIMIT) return file.name;
  }
  return null;
}

export const doesNotFit = (name: string): string => t('phone.ui.files_limit', { name });

export function fitting(held: readonly AttachedFile[], came: readonly AttachedFile[]): { files: AttachedFile[]; errors: string[] } {
  const files: AttachedFile[] = [];
  const errors: string[] = [];
  for (const file of came) {
    if (overLimit([...held, ...files, file]) === null) {
      files.push(file);
      continue;
    }
    file.remove();
    errors.push(doesNotFit(file.name));
  }
  return { files, errors };
}

export function saveIn(session: { saveFile: SaveFile }, machine: string): SaveFile {
  return async (name, data) => {
    try {
      return await session.saveFile(name, data);
    } catch (error) {
      if (error instanceof Error && /^unknown command\b/i.test(error.message)) throw new Error(t('phone.ui.files_unsupported', { machine }));
      throw error;
    }
  };
}

export interface FilesPort {
  save: SaveFile;
  send(message: string): Promise<unknown>;
  left(): boolean;
  clock: Clock;
  more?: boolean;
}

function withSaved(error: unknown, files: readonly AttachedFile[]): unknown {
  const names = files.filter((file) => file.path !== null).map((file) => file.name);
  if (!names.length || !(error instanceof Error)) return error;
  const why = /[.!?…]$/.test(error.message) ? error.message : `${error.message}.`;
  const says = t('native.composer.files_saved_already', { why, names: names.join(', ') });
  return error instanceof RelayRequestError ? new RelayRequestError(says, error.kind, error.reply) : new Error(says);
}

export async function sendWithFiles(text: string, files: readonly AttachedFile[], port: FilesPort): Promise<void> {
  const wanted = () => files.filter((file) => !file.removed);
  const big = overLimit(wanted());
  if (big !== null) throw new Error(doesNotFit(big));
  const leftBehind = () => new Error(t('native.composer.files_left'));
  for (const file of files) {
    try {
      await file.save(port.save, port.clock);
    } catch (error) {
      throw port.left() ? leftBehind() : withSaved(error, wanted());
    }
  }
  if (port.left()) throw leftBehind();
  const paths = wanted().map((file) => file.path!);
  if (!text && !paths.length && !port.more) return;
  await port.send(paths.length ? withFiles(text, paths) : text);
}
