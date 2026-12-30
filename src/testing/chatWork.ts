import { chatKey, ChatWorks, type ChatWork } from '../conversation/chatWork';
import type { AttachedFile } from '../conversation/files';
import type { PickedImage } from '../conversation/ui/images';
import { MemoryStorage } from '../machines/store';

export function chatWith(text = ''): ChatWork<PickedImage> {
  const work = new ChatWorks<PickedImage>({ storage: new MemoryStorage() }).chat(chatKey('here', 's-1'));
  work.write(text);
  return work;
}

export async function put<I>(work: ChatWork<I>, text: string, images: readonly I[] = [], files: readonly AttachedFile[] = []): Promise<void> {
  work.clear();
  work.write(text);
  if (images.length || files.length) await work.attach(async () => ({ images, files, errors: [] }));
}
