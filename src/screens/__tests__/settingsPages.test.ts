import { categoryOf, SETTINGS_CATEGORIES, SETTINGS_SUBPAGES, shownCategories } from '../settingsPages';

describe('settings categories', () => {
  it('keeps the desktop’s order and names for the categories considered on a phone', () => {
    expect(SETTINGS_CATEGORIES.map((c) => c.label)).toEqual(['General', 'Appearance', 'Agents', 'Models', 'Integrations', 'Remote access', 'Notifications', 'Extensions', 'Updates', 'About']);
  });

  it('shows only the pages that have something in them', () => {
    expect(shownCategories().map((c) => c.id)).toEqual(['general', 'voice-models', 'appearance', 'agents', 'models', 'remote-access', 'notifications', 'water', 'updates', 'about']);
  });

  it('names each shown page’s sections after the desktop’s pages', () => {
    const sections = Object.fromEntries(shownCategories().map((c) => [c.id, c.sections]));
    expect(sections).toEqual({
      general: ['Gentle Shell', 'Where agents run', 'Voice', 'Diagnostics'],
      'voice-models': ['This phone', 'Dictation engine', 'Models'],
      appearance: ['Workspace', 'Typography', 'Themes', 'Visual effects'],
      agents: ['Gentle AI', 'Per session'],
      models: ['Profiles & providers'],
      'remote-access': ['Machines', 'Add a machine'],
      notifications: ['This phone', 'Push from the machine (UnifiedPush)', 'ntfy'],
      water: ['Water reminder'],
      updates: ['Gentle Shell and Engram'],
      about: ['Gentle Shell', 'Transport', 'Third-party licenses'],
    });
  });

  it('lists the desktop’s Notifications › Water reminder page (navigation.rs `NotificationsWater`) after its category', () => {
    expect(SETTINGS_SUBPAGES.map((p) => [p.id, p.parent])).toEqual([
      ['voice-models', 'general'],
      ['water', 'notifications'],
    ]);
    const water = categoryOf('water');
    expect(water.label).toBe('Water reminder');
    expect(water.description).toBe('A reminder to drink water');
    expect(water.icon).toBe('droplets');
  });

  it('lists Voice models after General', () => {
    const page = categoryOf('voice-models');
    expect(page.label).toBe('Voice models');
    expect(page.description).toBe('Dictate without the network, on this phone');
    expect(page.icon).toBe('mic');
  });

  it('says why each left-out category is left out', () => {
    const omitted = Object.fromEntries(SETTINGS_CATEGORIES.filter((c) => !c.sections.length).map((c) => [c.id, c.omitted]));
    expect(Object.keys(omitted)).toEqual(['integrations', 'extensions']);
    expect(omitted.integrations).toMatch(/mcp\.json/);
    expect(omitted.extensions).toMatch(/settings\.json/);
  });
});
