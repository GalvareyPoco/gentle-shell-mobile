import { CameraView } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform } from 'react-native';

import { t } from '../../i18n';
import type { ReadPicked } from '../picks';
import type { OutgoingImage } from '../types';
import { placeOf } from '../chatWork';
import { appChats, appStorage } from './appChats';

export const IMAGE_SIDE = 1600;
export const IMAGE_BYTES = 1.5e6;
export const JPEG_QUALITY = 0.85;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export interface PickedImage extends OutgoingImage {
  uri: string;
}

export function pickedAgain(image: OutgoingImage): PickedImage {
  return 'uri' in image ? (image as PickedImage) : { ...image, uri: `data:${image.mimeType};base64,${image.data}` };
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

function drop(entry: () => File | Directory): void {
  try {
    entry().delete();
  } catch {
  }
}

let opened = false;
let recovering: Promise<void> = Promise.resolve();

async function dropLeftovers(): Promise<void> {
  await recovering;
  if (opened) return;
  opened = true;
  for (const folder of ['ImagePicker', 'ImageManipulator']) drop(() => new Directory(Paths.cache, folder));
}

export async function pickImages(): Promise<ReadPicked<PickedImage> | null> {
  await dropLeftovers();
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 1, exif: false });
  if (result.canceled) return null;
  return async () => {
    const images: PickedImage[] = [];
    const errors: string[] = [];
    for (const asset of result.assets ?? []) {
      try {
        images.push(await readPickedImage(asset));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    return { images, files: [], errors };
  };
}

export type PhotoTaker = () => Promise<ReadPicked<PickedImage> | null>;

export class CameraRefused extends Error {}

async function readPhoto(asset: ImagePicker.ImagePickerAsset): Promise<PickedImage> {
  try {
    const { type, mimeType, data, uri } = await readPickedImage(asset);
    if (uri !== asset.uri) drop(() => new File(uri));
    return pickedAgain({ type, mimeType, data });
  } finally {
    drop(() => new File(asset.uri));
  }
}

const CAMERA_KEY = 'gentle-shell-mobile/camera/v1';

interface TakenFor {
  chat: string;
  machine: string;
  before: string[];
  tried: boolean;
}

function pickerFiles(): File[] {
  try {
    return new Directory(Paths.cache, 'ImagePicker').list().filter((entry): entry is File => entry instanceof File);
  } catch {
    return [];
  }
}

const store = (value: string): Promise<boolean> =>
  appStorage()
    .setItem(CAMERA_KEY, value)
    .then(
      () => true,
      () => false,
    );

let taking = 0;

async function remember(chat: string | undefined): Promise<() => void> {
  if (Platform.OS !== 'android' || !chat) return () => undefined;
  const mine = ++taking;
  await store(JSON.stringify({ chat, before: pickerFiles().map((file) => file.uri) }));
  return () => {
    if (mine === taking) void store('');
  };
}

function readTakenFor(raw: string | null): TakenFor | null {
  try {
    const { chat, before, tried } = JSON.parse(raw ?? '') as { chat: string; before: string[]; tried?: boolean };
    const machine = placeOf(chat);
    return Array.isArray(before) ? { chat, machine, before, tried: tried === true } : null;
  } catch {
    return null;
  }
}

async function measured(file: File): Promise<ImagePicker.ImagePickerAsset> {
  const image = await ImageManipulator.manipulate(file.uri).renderAsync();
  const { width, height } = image;
  image.release();
  return { uri: file.uri, width, height, mimeType: 'image/jpeg', fileSize: file.size };
}

const takenSince = ({ before }: TakenFor): File[] => pickerFiles().filter((file) => !before.includes(file.uri));

async function recover(isKnown: (machine: string) => boolean): Promise<void> {
  const taken = readTakenFor(await appStorage().getItem(CAMERA_KEY));
  if (!taken) return;
  const files = takenSince(taken);
  const [photo] = files.filter((file) => file.size > 0).sort((a, b) => b.size - a.size);
  try {
    if (!photo && !taken.tried) return;
    if (!isKnown(taken.machine)) return Alert.alert(t('native.composer.photo_lost'));
    const chats = appChats();
    await chats.load();
    const safe = !taken.tried && (await store(JSON.stringify({ ...taken, tried: true })));
    await chats.chat(taken.chat).attach(async () => {
      const image = photo && safe ? await measured(photo).then(readPhoto).catch(() => null) : null;
      return image ? { images: [image], files: [], errors: [] } : { images: [], files: [], errors: [t('native.composer.photo_lost')] };
    });
  } finally {
    files.forEach((file) => drop(() => file));
    await store('');
  }
}

export interface PhotoChat {
  machine: string;
  sessionId: string;
}

export async function photoChat(isKnown: (machine: string) => boolean): Promise<PhotoChat | null> {
  if (Platform.OS !== 'android') return null;
  const taken = readTakenFor(await appStorage().getItem(CAMERA_KEY));
  if (!taken || !isKnown(taken.machine)) return null;
  if (!taken.tried && !takenSince(taken).some((file) => file.size > 0)) return null;
  const [, sessionId] = JSON.parse(taken.chat) as [string, unknown];
  return typeof sessionId === 'string' ? { machine: taken.machine, sessionId } : null;
}

export function recoverPhoto(isKnown: (machine: string) => boolean): Promise<void> {
  if (Platform.OS === 'android') recovering = recovering.then(() => recover(isKnown)).catch(() => undefined);
  return recovering;
}

let noCameraApp = false;

async function takePhoto(chat?: string): Promise<ReadPicked<PickedImage> | null> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new CameraRefused(t('native.composer.camera_refused'));
  await dropLeftovers();
  const forget = await remember(chat);
  let result: ImagePicker.ImagePickerResult;
  try {
    result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, exif: false });
  } catch (error) {
    forget();
    noCameraApp = /resolve activity/i.test(String(error));
    throw new Error(t(noCameraApp ? 'native.composer.no_camera' : 'native.composer.camera_failed'));
  }
  const [asset] = result.assets ?? [];
  if (result.canceled || !asset) {
    forget();
    return null;
  }
  return async () => {
    try {
      return { images: [await readPhoto(asset)], files: [], errors: [] };
    } finally {
      forget();
    }
  };
}

const ANDROID_10 = 29;

export function systemCamera(chat?: string): PhotoTaker | null {
  if (typeof ImagePicker.launchCameraAsync !== 'function') return null;
  const has = Platform.OS === 'ios' ? CameraView?.isDocumentScannerAvailable === true : Platform.OS === 'android' && Number(Platform.Version) >= ANDROID_10 && !noCameraApp;
  return has ? () => takePhoto(chat) : null;
}
