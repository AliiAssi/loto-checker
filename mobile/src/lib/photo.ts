import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

// Photos are resized on the phone (~1600 px long edge, JPEG 0.7) before upload, and kept
// ON THE PHONE ONLY: the server never stores them.
const LONG_EDGE = 1600;

export type PhotoSource = 'camera' | 'gallery';

export interface Photo {
  /** A local file with the resized photo. */
  uri: string;
  base64: string;
}

/** null when the customer cancelled; throws 'permission' when the camera or photos were refused. */
export async function takePhoto(source: PhotoSource): Promise<Photo | null> {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('permission');

  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
  const picked = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > LONG_EDGE) {
    context.resize(asset.width >= asset.height ? { width: LONG_EDGE } : { height: LONG_EDGE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!saved.base64) throw new Error('no image data');
  return { uri: saved.uri, base64: saved.base64 };
}

const folder = () => new Directory(Paths.document, 'tickets');
const fileFor = (ticketId: string) => new File(folder(), `${ticketId}.jpg`);

/** Keep the photo next to the ticket, for the history thumbnails. */
export async function keepPhoto(ticketId: string, uri: string): Promise<void> {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true });
  const target = fileFor(ticketId);
  if (target.exists) target.delete();
  await new File(uri).copy(target);
}

export function photoUri(ticketId: string): string | null {
  const file = fileFor(ticketId);
  return file.exists ? file.uri : null;
}
