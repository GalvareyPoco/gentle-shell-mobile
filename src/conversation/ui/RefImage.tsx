import { createContext, useContext, useEffect, useState } from 'react';
import { Image, Pressable, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';

import { useT } from '../../i18n';
import { colors } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import type { TranscriptImage } from '../types';
import { ImageViewer } from './ImageViewer';
import { useTheme } from '../../theme/store';

type Fetched = { mimeType: string; data: string } | null;

export class ImageFetches {
  private readonly known = new Map<string, Promise<Fetched>>();

  constructor(private readonly fetch: (ref: string) => Promise<Fetched>) {}

  get(ref: string): Promise<Fetched> {
    let found = this.known.get(ref);
    if (!found) {
      found = this.fetch(ref);
      this.known.set(ref, found);
      found.catch(() => this.known.delete(ref));
    }
    return found;
  }
}

export const ImageFetchContext = createContext<ImageFetches | null>(null);

export function TranscriptPicture({ image, label, style, placeholder }: { image: TranscriptImage; label: string; style: StyleProp<ImageStyle>; placeholder: StyleProp<ViewStyle> }) {
  useTheme();
  const t = useT();
  const fetches = useContext(ImageFetchContext);
  const ref = 'ref' in image ? image.ref : null;
  const [fetched, setFetched] = useState<Fetched | undefined>(undefined);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    if (!ref || !fetches) return;
    let live = true;
    fetches.get(ref).then(
      (found) => live && setFetched(found),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [ref, fetches]);
  const data = 'data' in image ? image : fetched ? { mimeType: fetched.mimeType || image.mimeType, data: fetched.data } : null;
  if (data) {
    const uri = `data:${data.mimeType};base64,${data.data}`;
    return (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel={t('native.image_viewer.open', { label })} accessibilityHint={t('native.image_viewer.open_hint')} onPress={() => setLarge(true)}>
          <Image source={{ uri }} style={style} />
        </Pressable>
        {large ? <ImageViewer uri={uri} label={label} onClose={() => setLarge(false)} /> : null}
      </>
    );
  }
  return (
    <View accessible accessibilityLabel={fetched === null ? t('native.conversation.image_gone', { label }) : label} style={placeholder}>
      <Glyph name={fetched === null ? 'circle-x' : 'file-text'} color={colors.faint} size={18} />
    </View>
  );
}
