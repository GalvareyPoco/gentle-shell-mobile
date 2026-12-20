import { loadRecognizer, type RecognizerModule } from './native';

export function recognizerSupport(module: RecognizerModule | null = loadRecognizer()): { available: boolean; onDevice: boolean } {
  if (!module) return { available: false, onDevice: false };
  let available = false;
  let onDevice = false;
  try {
    available = !!module.isRecognitionAvailable();
  } catch {
    available = false;
  }
  try {
    onDevice = available && !!module.supportsOnDeviceRecognition();
  } catch {
    onDevice = false;
  }
  return { available, onDevice };
}
