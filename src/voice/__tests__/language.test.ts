import { recognitionLanguage } from '../language';

describe('recognitionLanguage', () => {
  it('takes the phone’s locale when it is the app’s language', () => {
    expect(recognitionLanguage('es', 'es-AR')).toBe('es-AR');
    expect(recognitionLanguage('en', 'en_GB')).toBe('en-GB');
  });

  it('uses the app language’s own tag when the phone speaks another one', () => {
    expect(recognitionLanguage('es', 'en-US')).toBe('es-ES');
    expect(recognitionLanguage('en', 'es-AR')).toBe('en-US');
  });

  it('uses the app language’s own tag when the phone says nothing or only the language', () => {
    expect(recognitionLanguage('en', '')).toBe('en-US');
    expect(recognitionLanguage('es', 'es')).toBe('es-ES');
  });
});
