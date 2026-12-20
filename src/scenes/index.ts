import { SCENE_NAMES, SCENE_SOURCES, SCENES_LICENSE } from './scenes.generated';

export { SCENE_NAMES, SCENES_LICENSE };
export { readSceneMessage, type SceneMessage, type SceneStats } from './messages';
export { sceneCall, scenePage, SCENE_CELL_SCALES, SCENE_CSP, type SceneCellScale, type SceneMotionId, type ScenePageOptions } from './page';
export { SCENE_FONT_FAMILY } from './font.generated';

export function sceneSource(name: string): string | null {
  return Object.prototype.hasOwnProperty.call(SCENE_SOURCES, name) ? SCENE_SOURCES[name] : null;
}
