import { useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import type { Selection } from '../conversation/caret';
import { useAttaching } from '../conversation/ui/composer/attaching';
import { AttachButton, AttachMenu, CameraRefusedLine, FileTiles, ImagesUnseenLine, ImageTiles, PreparingLine, SendingLine } from '../conversation/ui/composer/Attachments';
import { DictationLine, DictationNoticeLine, MicButton, useEscapeCancels } from '../conversation/ui/composer/DictationControls';
import { useComposerDraft } from '../conversation/ui/composer/draft';
import { systemFilePicker } from '../conversation/ui/files';
import { systemCamera } from '../conversation/ui/images';
import { space, touch } from '../theme';
import { useDictation } from '../voice/useDictation';
import type { Talk } from './talk';

export interface Showing {
  shown: boolean;
  inSight: boolean;
  dictates: boolean;
  onNoModel(): void;
}

export interface ExtrasOptions extends Showing {
  talk: Talk;
  draft: string;
  sending: boolean;
  unseenBy: string | null;
  input: RefObject<object | null>;
}

export interface Extras {
  above: ReactNode;
  attach: ReactNode;
  mic: ReactNode;
  holds: boolean;
  waits: boolean;
  onSelect(selection: Selection): void;
}

export function useExtras({ talk, draft, sending, unseenBy, input, shown, inSight, dictates, onNoModel }: ExtrasOptions): Extras {
  const work = talk.chat(draft);
  const { draft: written } = useComposerDraft(work, input);
  const images = useSyncExternalStore(talk.subscribe, () => talk.images(draft));
  const files = useSyncExternalStore(talk.subscribe, () => talk.files(draft));
  const preparing = useSyncExternalStore(work.subscribe, () => work.attaching);
  const attaching = useAttaching(work, { filePicker: systemFilePicker(), camera: systemCamera(draft), say: (why) => talk.say(why ? { kind: 'refused', text: why } : null) });
  const here = shown && dictates;
  const dictation = useDictation({ home: dictates ? work : undefined, shown: here, inSight, shortcut: here && !sending, write: written.dictate, onNoModel });
  useEscapeCancels(dictation, here);
  const dictating = dictation.state !== 'idle';
  const holds = images.length + files.length > 0;
  return {
    above: (
      <>
        {attaching.open && !sending ? <AttachMenu {...attaching.menu} /> : null}
        {preparing ? <PreparingLine onCancel={work.stopAttaching} /> : null}
        {attaching.refused ? <CameraRefusedLine /> : null}
        {images.length && unseenBy ? <ImagesUnseenLine model={unseenBy} /> : null}
        {dictation.notice ? <DictationNoticeLine notice={dictation.notice} /> : null}
        {dictating ? <DictationLine state={dictation.state} levels={dictation.levels} onCancel={dictation.cancel} /> : null}
        {holds ? (
          <ScrollView style={styles.held} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
            <View style={styles.tiles} pointerEvents={sending ? 'none' : 'auto'}>
              <ImageTiles images={images} onRemove={(image) => work.removeImage(image)} />
              <FileTiles files={files} onRemove={(file) => work.removeFile(file)} />
            </View>
          </ScrollView>
        ) : null}
        {sending && files.length ? <SendingLine files={files} onItsWay={false} /> : null}
      </>
    ),
    attach: (
      <View style={styles.tool}>
        <AttachButton choices={attaching.choices} open={attaching.open} disabled={sending} onPress={attaching.press} />
      </View>
    ),
    mic: dictation.supported ? (
      <View style={styles.tool}>
        <MicButton dictation={dictation} disabled={sending} />
      </View>
    ) : null,
    holds,
    waits: preparing || dictating,
    onSelect: written.select,
  };
}

const HELD_MOST = 172;

const styles = StyleSheet.create({
  held: { flexGrow: 0, maxHeight: HELD_MOST },
  tiles: { gap: space.gap, paddingTop: space.gutter, paddingRight: space.gutter },
  tool: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' },
});
