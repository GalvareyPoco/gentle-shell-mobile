import type { PermissionAnswer } from './native';

export const SYSTEM_ANSWER_MS = 8_000;

export function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function askPermission(
  current: () => Promise<PermissionAnswer> | undefined,
  request: () => Promise<PermissionAnswer>,
): Promise<boolean | 'late'> {
  try {
    // Ask only when not granted yet: on Android a request for a permission already granted can
    // open and close the system's dialog without ever answering.
    const known = await within(Promise.resolve(current()), SYSTEM_ANSWER_MS, undefined);
    if (known?.granted) return true;
    return await within<boolean | 'late'>(
      request().then((answer) => answer.granted),
      SYSTEM_ANSWER_MS,
      'late',
    );
  } catch {
    return false;
  }
}
