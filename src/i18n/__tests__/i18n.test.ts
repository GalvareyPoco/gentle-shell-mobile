import en from '../locales/en.json';
import es from '../locales/es.json';
import { formatClock, formatCount, formatDay, formatRelative, formatShortDate, t, translate, translatePlural } from '..';
import { normalizeLanguage, readPreference, resolveLanguage } from '../locale';
import { chooseLanguage, getLanguage, getPreference, LANGUAGE_KEY, resetLanguageForTest, setLanguageForTest, startWithLanguage, subscribeLanguage } from '../store';

const placeholders = (text: string) => [...text.matchAll(/\{[A-Za-z_0-9]*\}/g)].map((m) => m[0]).sort();

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => void data.set(key, value),
  };
}

afterEach(() => resetLanguageForTest());

describe('the catalogs', () => {
  const enKeys = Object.keys(en).sort();
  const esKeys = Object.keys(es).sort();

  it('have the same keys in English and Spanish', () => {
    expect(enKeys.filter((k) => !(k in es))).toEqual([]);
    expect(esKeys.filter((k) => !(k in en))).toEqual([]);
  });

  it('have the same placeholders in both languages', () => {
    const differ = enKeys.filter((k) => placeholders((en as Record<string, string>)[k]).join() !== placeholders((es as Record<string, string>)[k]).join());
    expect(differ).toEqual([]);
  });

  it('have no empty text', () => {
    expect(enKeys.filter((k) => !(en as Record<string, string>)[k])).toEqual([]);
    expect(esKeys.filter((k) => !(es as Record<string, string>)[k])).toEqual([]);
  });

  it('have no Spanish text of length 0 (a space is text: `date.full.before_year` is " ")', () => {
    const values = Object.entries(es as Record<string, unknown>);
    expect(values.filter(([, v]) => typeof v !== 'string' || v.length === 0).map(([k]) => k)).toEqual([]);
    expect(values).toHaveLength(enKeys.length);
  });

  it('pair every plural form with its other form', () => {
    const ones = enKeys.filter((k) => k.endsWith('.one'));
    expect(ones.filter((k) => !(k.replace(/\.one$/, '.other') in en) && !(k.startsWith('command_center.') && k.replace(/\.one$/, '.many') in en))).toEqual([]);
  });

  it('keep the phone’s own text under native.* and the rest as the desktop words it', () => {
    expect(translate('en', 'workspace.tabs.search_placeholder')).toBe('Search tabs');
    expect(translate('es', 'workspace.tabs.search_placeholder')).toBe('Buscar pestañas');
    expect(translate('es', 'settings.language.title')).toBe('Idioma de la interfaz');
  });
});

describe('the profile words the desktop reworded', () => {
  it.each([
    ['profiles.empty.none', 'No profiles left. Create one with New profile.', 'No queda ningún perfil. Crea uno con Nuevo perfil.'],
    ['profiles.footer.pin_repo', 'Use in this repo (this clone only)', 'Usar en este repo (solo este clon)'],
    ['profiles.footer.publish', 'Publish to repo (committed file)', 'Publicar en el repo (archivo versionado)'],
    ['profiles.mode.label', 'Who writes code', 'Quién escribe el código'],
    ['profiles.scope.no_parts', 'Not in use', 'Sin usar'],
    ['profiles.scope.used_in_session', 'In this session', 'En esta sesión'],
    ['settings.appearance.theme.panel_borders_neutral', 'Neutral', 'Neutral'],
  ] as const)('%s', (key, english, spanish) => {
    expect([translate('en', key), translate('es', key)]).toEqual([english, spanish]);
  });
});

describe('the Command center’s words, as the desktop has them', () => {
  it.each([
    ['command_center.needs_you.none', 'No session needs you', 'Ninguna sesión te necesita'],
    ['command_center.needs_you.many', '{} sessions need you', '{} sesiones te necesitan'],
    ['command_center.state.done', 'finished', 'por revisar'],
    ['command_center.open', 'Open session', 'Abrir la sesión'],
    ['command_center.later', 'Later', 'Más tarde'],
    ['command_center.hint.answer', 'Answer “{}” in your own words', 'Responde a “{}” con tus palabras'],
    ['command_center.hint.subagent', 'Tell “{}” something about this subagent', 'Dile algo a “{}” sobre este subagente'],
    ['command_center.hint.write', 'Write to “{}”', 'Escribe a “{}”'],
    ['command_center.put_off', '“{}” waits for later.', '“{}” queda para más tarde.'],
    ['command_center.see', 'See “{}”', 'Ver “{}”'],
    ['command_center.sent', 'Sent to “{}”', 'Enviado a “{}”'],
    ['command_center.sent_about', 'Sent to “{}”, about {}', 'Enviado a “{}”, sobre {}'],
    ['command_center.sent_answer', 'Sent to “{}”: {}', 'Enviado a “{}”: {}'],
    ['command_center.subagent.asked', 'What “{}” asked it to do', 'Qué le pidió “{}”'],
    ['command_center.subagent.asks', 'It asked “{}” and waits for the answer:', 'Le preguntó a “{}” y espera la respuesta:'],
    ['command_center.subagent.goes', 'It only listens to “{}”. What you write above goes there and names this subagent.', 'Solo escucha a “{}”. Lo que escribas arriba va ahí y nombra a este subagente.'],
    ['command_center.subagent.not_answer', "It doesn't answer the question “{}” has for you.", 'No responde la pregunta que “{}” tiene para ti.'],
    ['command_center.subagent.of', 'Subagent of “{}”', 'Subagente de “{}”'],
    ['command_center.subagent.unlisted', '“{}” no longer lists this subagent. This is the last that was known.', '“{}” ya no muestra este subagente. Esto es lo último que se supo.'],
    ['command_center.subagent.waits', 'It waits for an answer. “{}” knows which one.', 'Espera una respuesta. “{}” sabe cuál.'],
  ] as const)('%s', (key, english, spanish) => {
    expect([translate('en', key), translate('es', key)]).toEqual([english, spanish]);
  });

  it('have no em dash', () => {
    const own = (catalog: Record<string, string>) => Object.entries(catalog).filter(([k, text]) => /^(command_center|native\.center)\./.test(k) && text.includes('\u2014'));
    expect([own(en), own(es)]).toEqual([[], []]);
  });
});

describe('t', () => {
  it('fills named and positional placeholders', () => {
    expect(translate('en', 'native.settings.language.system')).toBe('System');
    expect(translate('es', 'native.settings.language.system')).toBe('Sistema');
    expect(translate('es', 'session.steps.read.one', 3)).toBe('Leyó 3 archivo');
  });

  it('reads the active language when called', () => {
    expect(t('settings.language.section')).toBe('Language');
    setLanguageForTest('es');
    expect(t('settings.language.section')).toBe('Idioma');
    expect(t.language).toBe('es');
  });
});

describe('plurals, with the desktop’s rule (1 is one, anything else other)', () => {
  it.each([
    ['en', 0, 'Read 0 files'],
    ['en', 1, 'Read 1 file'],
    ['en', 2, 'Read 2 files'],
    ['es', 0, 'Leyó 0 archivos'],
    ['es', 1, 'Leyó 1 archivo'],
    ['es', 2, 'Leyó 2 archivos'],
    ['es', 21, 'Leyó 21 archivos'],
  ] as const)('%s %d', (language, count, expected) => {
    expect(translatePlural(language, 'session.steps.read', count)).toBe(expected);
  });

  it('fills a plural in one pass: a value that reads {} or {n} is kept as it is, not replaced by the count', () => {
    expect(translatePlural('en', 'native.profiles.seed_body', 2, { machine: '{}' })).toBe(
      'Writes {}’s profiles.json with one profile, "current", holding the routing in effect (2 routes), and makes it the default for new sessions.',
    );
    expect(translatePlural('es', 'native.profiles.seed_body', 1, { machine: '{n}' })).toBe(
      'Escribe el profiles.json de {n} con un perfil, "current", que guarda el ruteo en efecto (1 ruta), y lo hace predeterminado para las sesiones nuevas.',
    );
    expect(translatePlural('es', 'native.machines.sessions', 3)).toBe('3 sesiones');
    expect(t.n('native.memory.count', 1)).toBe('1 memory');
  });

  it('keeps a value that reads $&, $1, $$ or {} literal, named or positional, in both languages', () => {
    for (const value of ['$&', '$1', '$$', "$'", '{}', '{title}']) {
      expect(translate('en', 'native.usage.card_label', { title: value })).toBe(`${value} usage`);
      expect(translate('es', 'native.usage.card_label', { title: value })).toBe(`Uso de ${value}`);
      expect(translate('en', 'workspace.remote_close.end', value)).toBe(`End it on ${value}`);
      expect(translate('es', 'workspace.remote_close.end', value)).toBe(`Terminarlo en ${value}`);
    }
    expect(translatePlural('en', 'native.profiles.seed_body', 1, { machine: '$&' })).toMatch(/^Writes \$&’s profiles\.json .*\(1 route\)/);
  });

  it('pluralizes relative months and years in Spanish', () => {
    const now = Date.UTC(2026, 11, 18);
    expect(formatRelative(now, now - 40 * 86_400_000, 'es')).toBe('hace 1 mes');
    expect(formatRelative(now, now - 70 * 86_400_000, 'es')).toBe('hace 2 meses');
    expect(formatRelative(now, now - 400 * 86_400_000, 'es')).toBe('hace 1 año');
    expect(formatRelative(now, now - 800 * 86_400_000, 'en')).toBe('2y ago');
  });
});

describe('formats, as the desktop’s catalog writes them', () => {
  const now = Date.UTC(2026, 11, 18, 12);
  it('relative times', () => {
    expect(formatRelative(now, now - 20_000, 'en')).toBe('just now');
    expect(formatRelative(now, now - 20_000, 'es')).toBe('ahora mismo');
    expect(formatRelative(now, now - 5 * 60_000, 'en')).toBe('5m ago');
    expect(formatRelative(now, now - 5 * 60_000, 'es')).toBe('hace 5 min');
    expect(formatRelative(now, now - 3 * 3_600_000, 'es')).toBe('hace 3 h');
    expect(formatRelative(now, now - 8 * 86_400_000, 'es')).toBe('hace 1 sem');
  });

  it('dates', () => {
    const day = Math.floor(Date.UTC(2026, 10, 20) / 86_400_000);
    expect(formatShortDate(day, 'en')).toBe('Nov 20');
    expect(formatShortDate(day, 'es')).toBe('20 nov');
    expect(formatDay(day, 'en')).toBe('Fri, Nov 20, 2026');
    expect(formatDay(day, 'es')).toBe('vie, 20 nov 2026');
  });

  it('the clock and counts', () => {
    expect(formatClock(Date.UTC(2026, 0, 1, 17, 30), 0)).toBe('5:30 p.m.');
    expect(formatClock(Date.UTC(2026, 0, 1, 0, 5), 0)).toBe('12:05 a.m.');
    expect(formatCount(1234567)).toBe('1,234,567');
  });
});

describe('the language choice', () => {
  it('reduces a locale to a language offered', () => {
    expect(normalizeLanguage('es-AR')).toBe('es');
    expect(normalizeLanguage('es_MX')).toBe('es');
    expect(normalizeLanguage('ES')).toBe('es');
    expect(normalizeLanguage('en-GB')).toBe('en');
    expect(normalizeLanguage('fr-FR')).toBe('en');
    expect(normalizeLanguage('')).toBe('en');
    expect(readPreference('es')).toBe('es');
    expect(readPreference('klingon')).toBe('system');
    expect(readPreference(null)).toBe('system');
    expect(resolveLanguage('system', () => 'es-ES')).toBe('es');
    expect(resolveLanguage('en', () => 'es-ES')).toBe('en');
  });

  it('starts from the phone’s locale when nothing is stored', async () => {
    const storage = memoryStorage();
    expect(await startWithLanguage(storage, () => 'es-AR')).toBe('es');
    expect(getPreference()).toBe('system');
    expect(await startWithLanguage(storage, () => 'de-DE')).toBe('en');
  });

  it('keeps a stored choice over the phone’s locale', async () => {
    const storage = memoryStorage({ [LANGUAGE_KEY]: 'en' });
    expect(await startWithLanguage(storage, () => 'es-AR')).toBe('en');
    expect(getPreference()).toBe('en');
  });

  it('applies a new choice at once, tells listeners and stores it', async () => {
    const storage = memoryStorage();
    await startWithLanguage(storage, () => 'en-US');
    const heard: string[] = [];
    const stop = subscribeLanguage(() => heard.push(getLanguage()));
    await chooseLanguage(storage, 'es');
    expect(getLanguage()).toBe('es');
    expect(heard).toEqual(['es']);
    expect(storage.data.get(LANGUAGE_KEY)).toBe('es');
    resetLanguageForTest();
    expect(await startWithLanguage(storage, () => 'en-US')).toBe('es');
    await chooseLanguage(storage, 'system');
    expect(getLanguage()).toBe('en');
    expect(storage.data.get(LANGUAGE_KEY)).toBe('system');
    stop();
  });

  it('treats a storage that fails as nothing stored', async () => {
    const broken = { getItem: () => Promise.reject(new Error('no')), setItem: async () => undefined };
    expect(await startWithLanguage(broken, () => 'es')).toBe('es');
  });
});
