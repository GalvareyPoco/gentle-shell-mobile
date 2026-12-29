import { useState } from 'react';

import { useBackClose } from '../../../ui/useBackClose';
import type { ChatWork } from '../../chatWork';
import { FILES_LIMIT } from '../../files';
import type { ReadPicked } from '../../picks';
import type { FilePicker } from '../files';
import { CameraRefused, pickImages, type PhotoTaker, type PickedImage } from '../images';

export interface AttachingOptions {
  filePicker: FilePicker | null;
  camera: PhotoTaker | null;
  say(why: string): void;
}

export interface Attaching {
  choices: boolean;
  open: boolean;
  refused: boolean;
  press(): void;
  close(): void;
  menu: { onPhoto?: () => void; onImages: () => void; onFiles?: () => void };
}

interface Asked {
  work: ChatWork<PickedImage>;
  open: boolean;
  refused: boolean;
}

export function useAttaching(work: ChatWork<PickedImage>, { filePicker, camera, say }: AttachingOptions): Attaching {
  const [asked, setAsked] = useState<Asked>({ work, open: false, refused: false });
  const { open, refused } = asked.work === work ? asked : { open: false, refused: false };
  const close = () => setAsked({ work, open: false, refused: false });
  const attach = async (pick: () => Promise<ReadPicked<PickedImage> | null>) => {
    close();
    say('');
    try {
      const read = await pick();
      if (read) await work.attach(read);
    } catch (e) {
      if (e instanceof CameraRefused) return setAsked((now) => (now.work === work ? { work, open: false, refused: true } : now));
      work.notAttached(e instanceof Error ? e.message : String(e));
    }
  };
  const room = () => FILES_LIMIT - (work.draft?.files ?? []).reduce((sum, file) => sum + file.size, 0);
  const choices = !!(camera || filePicker);
  useBackClose(close, open && choices);
  const onImages = () => void attach(pickImages);
  return {
    choices,
    open: open && choices,
    refused,
    press: choices ? () => setAsked({ work, open: !open, refused }) : onImages,
    close,
    menu: {
      onPhoto: camera ? () => void attach(camera) : undefined,
      onImages,
      onFiles: filePicker ? () => void attach(() => filePicker(room())) : undefined,
    },
  };
}
