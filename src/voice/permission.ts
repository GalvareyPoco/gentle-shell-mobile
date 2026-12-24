import type { GentleRecorderModule } from '../../modules/gentle-recorder';

const STATUS_MS = 8_000;

function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function askPermission(module: Pick<GentleRecorderModule, 'getPermission' | 'requestPermission'>): Promise<boolean> {
  try {
    // Ask only when not granted yet: on Android a request for a permission already granted can
    // open and close the system's dialog without ever answering.
    const known = await within(module.getPermission(), STATUS_MS);
    return known?.granted || (await module.requestPermission()).granted;
  } catch {
    return false;
  }
}
