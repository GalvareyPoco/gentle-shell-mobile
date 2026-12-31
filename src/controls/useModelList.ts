import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { SessionControls, type ControlsState } from './controls';
import type { DesktopLink } from './desktopLink';

export function useModelList(link: DesktopLink): { controls: SessionControls; state: ControlsState } {
  const controls = useMemo(
    () =>
      new SessionControls({
        command: (command) => link.command(command),
        desktopRequest: (method, params) => link.request(method, params),
        desktopWrite: (method, params, options) => link.write(method, params, options),
        commandWrite: (command, options) => link.commandWrite(command, options),
      }),
    [link],
  );
  const state = useSyncExternalStore(controls.subscribe, controls.snapshot);
  useEffect(() => {
    const { conversation } = link;
    let live = conversation.view.status === 'live';
    const offModels = conversation.onModelsChanged(() => controls.modelsChanged());
    const offView = conversation.subscribe(({ status }) => {
      const was = live;
      live = status === 'live';
      if (live && !was) controls.reconnected();
    });
    return () => {
      offModels();
      offView();
      controls.stopModels();
    };
  }, [link, controls]);
  return { controls, state };
}
