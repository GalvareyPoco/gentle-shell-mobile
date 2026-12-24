import { Directory, File, Paths } from 'expo-file-system';

export interface ModelInstaller {
  modelsDirectory(): string;
  installModel(fromUri: string, name: string): Promise<string>;
}

export interface DownloadOptions {
  signal: AbortSignal;
  onProgress: (received: number) => void;
}

export interface ModelFiles {
  freeBytes(): number | null;
  partUri(name: string): string;
  installedUri(name: string): string;
  size(uri: string): number | null;
  remove(uri: string): void;
  clearParts(): void;
  download(url: string, partUri: string, options: DownloadOptions): Promise<void>;
  sha256(uri: string): Promise<string>;
  install(partUri: string, name: string): Promise<void>;
}

const PARTS = 'voice-models';

const partsDirectory = () => new Directory(Paths.cache, PARTS);

function removeFile(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

function download(url: string, partUri: string, { signal, onProgress }: DownloadOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const task = File.createDownloadTask(url, new File(partUri), {
      sessionType: 'foreground',
      onProgress: ({ bytesWritten }) => onProgress(bytesWritten),
    });
    // On Android a cancelled task may never settle, or may still write its file, so the abort ends the wait itself.
    const abort = () => {
      reject(new Error('Download cancelled'));
      task.cancel();
    };
    const settle = (finish: () => void) => {
      signal.removeEventListener('abort', abort);
      if (!signal.aborted) return finish();
      try {
        removeFile(partUri);
      } catch {
      }
    };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort);
    task.downloadAsync().then(
      (file) => settle(() => (file ? resolve() : reject(new Error('Download paused')))),
      (error: unknown) => settle(() => reject(error)),
    );
  });
}

export function expoModelFiles(installer: ModelInstaller): ModelFiles {
  return {
    freeBytes: () => Paths.availableDiskSpace ?? null,
    partUri: (name) => new File(partsDirectory(), name).uri,
    installedUri: (name) => {
      const directory = installer.modelsDirectory();
      return new File(directory.startsWith('/') ? `file://${directory}` : directory, name).uri;
    },
    size: (uri) => {
      const file = new File(uri);
      return file.exists ? file.size : null;
    },
    remove: removeFile,
    clearParts: () => {
      const directory = partsDirectory();
      if (directory.exists) directory.delete();
    },
    download,
    sha256: (uri) => new File(uri).digest('SHA-256'),
    install: async (partUri, name) => {
      await installer.installModel(partUri, name);
    },
  };
}
