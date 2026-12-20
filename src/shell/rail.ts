import { t } from '../i18n';
import type { Capabilities } from '../relay/capabilities';

export type RailPanel = 'files' | 'changes' | 'history' | 'agents' | 'memory';
export type RailTarget =
  | { kind: 'panel'; panel: RailPanel }
  | { kind: 'overlay'; overlay: 'usage' | 'sessions' | 'providers' | 'profiles' }
  | { kind: 'settings' };

export interface RailTool {
  id: string;
  label: string;
  icon: 'files' | 'git-branch' | 'activity' | 'brain' | 'users' | 'gauge' | 'history' | 'layers' | 'key-round' | 'settings';
  target: RailTarget;
}

/** The tools the shown tab's machine offers, in the desktop's order, named in the active language. */
export function railTools(capabilities: Capabilities): RailTool[] {
  const tools: (RailTool | false)[] = [
    capabilities.files && { id: 'files', label: t('settings.appearance.layout.tool.files'), icon: 'files', target: { kind: 'panel', panel: 'files' } },
    capabilities.exec && { id: 'git', label: t('settings.appearance.layout.tool.git'), icon: 'git-branch', target: { kind: 'panel', panel: 'changes' } },
    capabilities.exec && { id: 'history', label: t('settings.appearance.layout.tool.history'), icon: 'activity', target: { kind: 'panel', panel: 'history' } },
    capabilities.engram && { id: 'engram', label: t('settings.appearance.layout.tool.engram'), icon: 'brain', target: { kind: 'panel', panel: 'memory' } },
    { id: 'agents', label: t('settings.appearance.layout.tool.agents'), icon: 'users', target: { kind: 'panel', panel: 'agents' } },
    { id: 'usage', label: t('settings.appearance.layout.tool.usage'), icon: 'gauge', target: { kind: 'overlay', overlay: 'usage' } },
    { id: 'sessions', label: t('settings.appearance.layout.tool.sessions'), icon: 'history', target: { kind: 'overlay', overlay: 'sessions' } },
    { id: 'profiles', label: t('settings.appearance.layout.tool.profiles'), icon: 'layers', target: { kind: 'overlay', overlay: 'profiles' } },
    { id: 'providers', label: t('settings.appearance.layout.tool.providers'), icon: 'key-round', target: { kind: 'overlay', overlay: 'providers' } },
    { id: 'configuration', label: t('settings.appearance.layout.tool.configuration'), icon: 'settings', target: { kind: 'settings' } },
  ];
  return tools.filter((tool): tool is RailTool => !!tool);
}

/** Which rail tool a drawer panel lights (Branches belongs to Git, Memory is Engram's). */
export function railSelected(panel: RailPanel | 'branches'): string {
  if (panel === 'agents') return 'agents';
  if (panel === 'memory') return 'engram';
  if (panel === 'history') return 'history';
  return panel === 'files' ? 'files' : 'git';
}
