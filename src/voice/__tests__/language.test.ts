import { dictationLanguage } from '../language';

it('is the app’s language unless another is chosen', () => {
  expect(dictationLanguage('app', 'es')).toBe('es');
  expect(dictationLanguage('app', 'en')).toBe('en');
  expect(dictationLanguage('fr', 'es')).toBe('fr');
});
