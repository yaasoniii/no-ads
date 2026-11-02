import { File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { DeviceOps, SaveError } from './download';

/** The real thing: files go through expo-file-system, the gallery, and the system share sheet. */
export const deviceOps: DeviceOps = {
  async fetchFile({ url, headers, filename, onProgress, signal }) {
    const destination = new File(Paths.cache, filename);
    if (destination.exists) destination.delete();
    const file = await File.downloadFileAsync(url, destination, {
      headers,
      signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (totalBytes > 0) onProgress(Math.min(1, bytesWritten / totalBytes));
      },
    });
    return file.uri;
  },

  async save({ uri, mode }) {
    if (mode === 'audio') {
      // Photo libraries don't take audio; the share sheet lets the user pick "Save to Files" etc.
      if (!(await Sharing.isAvailableAsync())) {
        throw new SaveError("Sharing isn't available on this device.", 'unavailable');
      }
      await Sharing.shareAsync(uri, { mimeType: 'audio/mpeg', dialogTitle: 'Save audio' });
      return 'share-sheet';
    }

    // writeOnly: we only ever add videos, never read the user's library.
    const permission = await MediaLibrary.requestPermissionsAsync(true);
    if (!permission.granted) {
      throw new SaveError(
        'No Ads needs permission to save to your photos. Allow it in your phone’s Settings and try again.',
        'permission',
      );
    }
    try {
      await MediaLibrary.Asset.create(uri);
    } catch {
      throw new SaveError('Could not save the video to your gallery.', 'failed');
    }
    return 'gallery';
  },

  async remove(uri) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // temp file; the OS clears the cache eventually
    }
  },
};
