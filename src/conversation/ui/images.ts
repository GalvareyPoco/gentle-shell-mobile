import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { t } from '../../i18n';
import type { OutgoingImage } from '../types';

export const IMAGE_SIDE = 1600;
export const IMAGE_BYTES = 1.5e6;
export const JPEG_QUALITY = 0.85;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export interface PickedImage extends OutgoingImage {
  uri: string;
}

function typeOf(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.mimeType) return asset.mimeType.toLowerCase();
  const ext = /\.(\w+)$/.exec(asset.fileName || asset.uri)?.[1]?.toLowerCase();
  return ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext ? `image/${ext}` : '';
}

export async function readPickedImage(asset: ImagePicker.ImagePickerAsset): Promise<PickedImage> {
  const mimeType = typeOf(asset);
  if (!mimeType.startsWith('image/')) throw new Error(t('native.composer.not_image', { name: asset.fileName || t('native.composer.that_file') }));
  const { width, height } = asset;
  const scale = width > 0 && height > 0 ? Math.min(1, IMAGE_SIDE / Math.max(width, height)) : 1;
  const heavy = (asset.fileSize ?? 0) > IMAGE_BYTES;
  if (scale < 1 || heavy || !IMAGE_TYPES.has(mimeType)) {
    const context = ImageManipulator.manipulate(asset.uri);
    if (scale < 1) context.resize({ width: Math.round(width * scale), height: Math.round(height * scale) });
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG, base64: true });
    if (!saved.base64) throw new Error(t('native.composer.read_image_failed'));
    return { type: 'image', mimeType: 'image/jpeg', data: saved.base64, uri: saved.uri };
  }
  try {
    const data = await new File(asset.uri).base64();
    return { type: 'image', mimeType, data, uri: asset.uri };
  } catch {
    throw new Error(t('native.composer.read_image_failed'));
  }
}

export async function pickImages(): Promise<{ images: PickedImage[]; errors: string[] }> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 1, exif: false });
  if (result.canceled) return { images: [], errors: [] };
  const images: PickedImage[] = [];
  const errors: string[] = [];
  for (const asset of result.assets ?? []) {
    try {
      images.push(await readPickedImage(asset));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { images, errors };
}
