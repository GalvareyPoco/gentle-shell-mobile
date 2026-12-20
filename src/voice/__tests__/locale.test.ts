import { dictationLanguage } from '../language';
import { localeCandidates } from '../locale';

describe('localeCandidates', () => {
  it('takes the exact tag when the recognizer has it', () => {
    expect(localeCandidates('es-AR', { locales: ['es-AR', 'es-US'], installed: ['es-AR', 'es-US'] })).toEqual({ installed: ['es-AR', 'es-US'], downloadable: [] });
  });

  it('es-PY: the installed Spanish region first, then the family order', () => {
    expect(localeCandidates('es-PY', { locales: ['en-US', 'es-ES', 'es-US'], installed: ['es-US'] })).toEqual({ installed: ['es-US'], downloadable: ['es-ES'] });
    expect(localeCandidates('es-PY', { locales: ['es-MX', 'es-ES', 'es-419', 'es-US'], installed: [] }).downloadable).toEqual(['es-US', 'es-419', 'es-ES', 'es-MX']);
  });

  it('a phone in Spain prefers es-ES', () => {
    expect(localeCandidates('es-ES', { locales: ['es-MX', 'es-US'], installed: [] }).downloadable).toEqual(['es-US', 'es-MX']);
    expect(localeCandidates('es-ES', { locales: ['es-MX', 'es-ES', 'es-US'], installed: [] }).downloadable[0]).toBe('es-ES');
  });

  it('the language alone comes last, and spellings are matched loosely', () => {
    expect(localeCandidates('es-PY', { locales: ['es', 'es_US'], installed: ['es'] })).toEqual({ installed: ['es'], downloadable: ['es_US'] });
  });

  it('never picks another language', () => {
    expect(localeCandidates('es-PY', { locales: ['en-US', 'pt-BR'], installed: ['en-US'] })).toEqual({ installed: [], downloadable: [] });
  });

  it('English: en-US first unless the phone is British-style', () => {
    expect(localeCandidates('en-CA', { locales: ['en-GB', 'en-US'], installed: [] }).downloadable).toEqual(['en-US', 'en-GB']);
    expect(localeCandidates('en-IE', { locales: ['en-US', 'en-GB'], installed: [] }).downloadable).toEqual(['en-GB', 'en-US']);
  });
});

describe('dictationLanguage', () => {
  it('“Same as the app” follows the app’s language in the phone’s region', () => {
    expect(dictationLanguage('app', 'es', 'es-PY')).toBe('es-PY');
    expect(dictationLanguage('app', 'es', 'en-US')).toBe('es-ES');
  });

  it('a chosen language wins over the app’s, in the phone’s region when it speaks it', () => {
    expect(dictationLanguage('en', 'es', 'es-PY')).toBe('en-US');
    expect(dictationLanguage('en', 'es', 'en-GB')).toBe('en-GB');
    expect(dictationLanguage('fr', 'es', 'es-PY')).toBe('fr');
    expect(dictationLanguage('fr', 'es', 'fr-CA')).toBe('fr-CA');
  });
});
