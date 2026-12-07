import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { DeviceOps, SaveError } from './download';
import { saveToDownloads } from './engine';

/** The gallery album downloads are saved to. */
const ALBUM = 'No Ads';

/** The real thing: videos go to the gallery, audio to Downloads. */
export const deviceOps: DeviceOps = {
  async save({ uri, mode, title }) {
    if (mode === 'audio') {
      // Photo libraries don't take audio: it goes to Download/No Ads, named after the video.
      try {
        const fileUri = await saveToDownloads(uri, title?.trim() || 'audio');
        return { destination: 'downloads', fileUri };
      } catch {
        // Older Android, or MediaStore refused: let the user pick where it goes.
      }
      if (!(await Sharing.isAvailableAsync())) {
        throw new SaveError("Sharing isn't available on this device.", 'unavailable');
      }
      await Sharing.shareAsync(uri, { mimeType: 'audio/mpeg', dialogTitle: 'Save audio' });
      return { destination: 'share-sheet', fileUri: null };
    }

    // writeOnly: we only ever add videos, never read the user's library.
    const permission = await MediaLibrary.requestPermissionsAsync(true);
    if (!permission.granted) {
      throw new SaveError(
        'No Ads needs permission to save to your photos. Allow it in your phone’s Settings and try again.',
        'permission',
      );
    }
    let fileUri: string | null;
    try {
      fileUri = await saveToAlbum(uri);
    } catch {
      // The album is a nicety: never lose the video over it.
      const asset = await MediaLibrary.Asset.create(uri).catch(() => {
        throw new SaveError('Could not save the video to your gallery.', 'failed');
      });
      fileUri = asset.id;
    }
    return { destination: 'gallery', fileUri };
  },
};

/**
 * Into a "No Ads" album (on Android: Pictures/No Ads/), not loose in DCIM. Look it up first
 * so every download lands in the same album; it's created with the first video.
 * Resolves to the saved video's content:// URI (an asset's id on Android), if known.
 */
async function saveToAlbum(uri: string): Promise<string | null> {
  const album = await MediaLibrary.Album.get(ALBUM).catch(() => null);
  if (album) {
    return (await MediaLibrary.Asset.create(uri, album)).id;
  }
  const created = await MediaLibrary.Album.create(ALBUM, [uri]);
  // A new album holds just this video.
  const assets = await created.getAssets().catch(() => []);
  return assets[0]?.id ?? null;
}
