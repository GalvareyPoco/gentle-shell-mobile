import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { t } from '../../i18n';
import { AttachedFile, cleanName, doesNotFit, FILES_LIMIT } from '../files';
import type { ReadPicked } from '../picks';

export type FilePicker = (room: number) => Promise<ReadPicked<never> | null>;

const FOLDER = 'attached-files';
let copies = 0;

function drop(folder: Directory): void {
  try {
    if (folder.exists) folder.delete();
  } catch {
  }
}

function dropPicked(picked: File): void {
  if (Platform.OS !== 'ios') return;
  try {
    picked.delete();
  } catch {
  }
}

function nameIn(uri: string): string {
  const last = uri.split('/').at(-1) ?? '';
  try {
    return cleanName(decodeURIComponent(last));
  } catch {
    return cleanName(last);
  }
}

const nameBeforeCopy = (uri: string): string => {
  const name = nameIn(uri);
  return name.includes('.') ? name : t('native.composer.that_file');
};

const unreadable = (uri: string) => new Error(t('phone.ui.file_unreadable', { name: nameBeforeCopy(uri) }));

async function copyOf(picked: File, room: number): Promise<AttachedFile> {
  if (picked.size > room) throw new Error(doesNotFit(nameBeforeCopy(picked.uri)));
  const folder = new Directory(Paths.cache, FOLDER, String(++copies));
  try {
    folder.create({ intermediates: true, idempotent: true });
    await picked.copy(folder);
    const [copy] = folder.list();
    if (!copy) throw unreadable(picked.uri);
    const size = copy.size ?? 0;
    const name = nameIn(copy.uri);
    if (size > room) throw new RangeError(doesNotFit(name));
    return new AttachedFile({ name, size, read: () => new File(copy.uri).base64(), release: () => drop(folder) });
  } catch (error) {
    drop(folder);
    if (error instanceof RangeError) throw error;
    throw unreadable(picked.uri);
  }
}

const pickFiles: FilePicker = async (room) => {
  const picked = await File.pickFileAsync({ multipleFiles: true });
  if (picked.canceled) return null;
  if (!copies) drop(new Directory(Paths.cache, FOLDER));
  return async () => {
    const files: AttachedFile[] = [];
    const errors: string[] = [];
    let left = Math.min(room, FILES_LIMIT);
    for (const file of picked.result) {
      try {
        const copy = await copyOf(file, left);
        left -= copy.size;
        files.push(copy);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      } finally {
        dropPicked(file);
      }
    }
    return { images: [], files, errors };
  };
};

export function systemFilePicker(): FilePicker | null {
  return typeof File?.pickFileAsync === 'function' ? pickFiles : null;
}
