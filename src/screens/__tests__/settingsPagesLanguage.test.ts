import { categoryOf, shownCategories } from '../../screens/settingsPages';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';

afterEach(() => resetLanguageForTest());

it('names the pages in the language of the moment', () => {
  setLanguageForTest('es');
  expect(shownCategories().map((c) => c.label)).toEqual(['General', 'Modelos de voz', 'Apariencia', 'Agentes', 'Modelos', 'Acceso remoto', 'Notificaciones', 'Recordatorio de agua', 'Actualizaciones', 'Acerca de']);
  expect(categoryOf('water').description).toBe('Un recordatorio para tomar agua');
});
