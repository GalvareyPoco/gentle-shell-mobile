import { MemoryStorage } from '../../machines/store';
import { VoiceSettings } from '../settings';

it('keeps the previous language when the new one cannot be saved', async () => {
  const storage = new MemoryStorage();
  const settings = new VoiceSettings(storage);
  await settings.setLanguage('es');
  jest.spyOn(storage, 'setItem').mockRejectedValueOnce(new Error('full'));
  await expect(settings.setLanguage('en')).rejects.toThrow('full');
  expect(settings.get().language).toBe('es');
  await settings.setLanguage('en');
  expect(settings.get().language).toBe('en');
});
