import { t, type TextKey } from '../i18n';

export type SettingsPageId = 'general' | 'appearance' | 'agents' | 'models' | 'integrations' | 'remote-access' | 'notifications' | 'water' | 'voice-models' | 'extensions' | 'updates' | 'about';

export type SettingsIcon = 'settings' | 'sparkles' | 'shield-check' | 'cpu' | 'plug' | 'globe' | 'bell' | 'droplets' | 'mic' | 'puzzle' | 'refresh-cw' | 'info';

export interface SettingsCategory {
  id: SettingsPageId;
  readonly label: string;
  icon: SettingsIcon;
  readonly sections: readonly string[];
  readonly omitted?: string;
  parent?: SettingsPageId;
  readonly description?: string;
}

function category(id: SettingsPageId, label: TextKey, icon: SettingsIcon, sections: readonly (TextKey | string)[], omitted?: TextKey, page?: { parent: SettingsPageId; description: TextKey }): SettingsCategory {
  return {
    id,
    icon,
    // No object spread here: compiled, it would read the getters below once, at load, in the language of that moment.
    parent: page?.parent,
    get description() {
      return page ? t(page.description) : undefined;
    },
    get label() {
      return t(label);
    },
    get sections() {
      return sections.map((s) => (s.includes('.') ? t(s as TextKey) : s));
    },
    get omitted() {
      return omitted ? t(omitted) : undefined;
    },
  };
}

export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  category('general', 'settings.nav.general', 'settings', ['Gentle Shell', 'settings.nav.general.backend', 'native.settings.voice.section', 'settings.nav.general.diagnostics']),
  category('appearance', 'settings.nav.appearance', 'sparkles', ['settings.nav.appearance.workspace', 'settings.nav.appearance.typography', 'settings.nav.appearance.themes', 'settings.nav.appearance.effects']),
  // Through the channel; Agent UI is left out: a remote session keeps its host's mode.
  category('agents', 'settings.nav.agents', 'shield-check', ['Gentle AI', 'native.settings.per_session']),
  category('models', 'settings.nav.models', 'cpu', ['settings.nav.models.providers']),
  category('integrations', 'settings.nav.integrations', 'plug', [], 'native.settings.omitted.integrations'),
  category('remote-access', 'settings.nav.remote_access', 'globe', ['workspace.machines.section', 'workspace.machines.add']),
  category('notifications', 'settings.nav.notifications', 'bell', ['native.notify.phone.section', 'native.notify.push.section', 'settings.remote.notify.ntfy']),
  category('extensions', 'settings.nav.extensions', 'puzzle', [], 'native.settings.omitted.extensions'),
  category('updates', 'settings.nav.updates', 'refresh-cw', ['settings.nav.updates.tools']),
  category('about', 'settings.nav.about', 'info', ['Gentle Shell', 'native.settings.transport', 'settings.about.third_party.section']),
];

export const SETTINGS_SUBPAGES: readonly SettingsCategory[] = [
  category(
    'voice-models',
    'native.settings.voice_models.title',
    'mic',
    ['native.settings.voice_models.phone', 'native.settings.voice_models.engine', 'native.settings.voice_models.models'],
    undefined,
    { parent: 'general', description: 'native.settings.voice_models.description' },
  ),
  category('water', 'settings.nav.notifications.water', 'droplets', ['settings.notifications.hydration.section'], undefined, { parent: 'notifications', description: 'settings.nav.notifications.water.description' }),
];

export function shownCategories(): SettingsCategory[] {
  return SETTINGS_CATEGORIES.filter((c) => c.sections.length > 0).flatMap((c) => [c, ...SETTINGS_SUBPAGES.filter((p) => p.parent === c.id)]);
}

export function categoryOf(id: SettingsPageId): SettingsCategory {
  return [...SETTINGS_CATEGORIES, ...SETTINGS_SUBPAGES].find((c) => c.id === id)!;
}
